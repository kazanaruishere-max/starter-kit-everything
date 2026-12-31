import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateTaskPacket } from "../scripts/governance.mjs";
import {
  claimTask,
  createTask,
  ERROR_CODES,
  integrateTask,
  isValidTaskId,
  markTaskReady,
  startTask,
  summarizeTasksHandoff,
  TASK_ID_RE,
} from "../scripts/task-isolation.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_CLI = join(ROOT, "scripts/ske.mjs");

function makeTempRepo({ skeConfig = null } = {}) {
  const rawDir = mkdtempSync(join(tmpdir(), "ske-batch3-"));
  const dir = realpathSync(rawDir);
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir, stdio: "ignore" });
  mkdirSync(join(dir, "src", "api"), { recursive: true });
  mkdirSync(join(dir, "src", "ui"), { recursive: true });
  writeFileSync(join(dir, "README.md"), "# Temp Batch3 Repo\n", "utf8");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "temp-batch3", version: "0.0.1" }, null, 2) + "\n", "utf8");
  writeFileSync(join(dir, "src", "api", "index.js"), "export const api = () => 'v1';\n", "utf8");
  writeFileSync(join(dir, "src", "ui", "index.js"), "export const ui = () => 'v1';\n", "utf8");
  if (skeConfig) {
    writeFileSync(join(dir, "ske.config.json"), JSON.stringify(skeConfig, null, 2) + "\n", "utf8");
  }
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "chore: initial commit"], { cwd: dir, stdio: "ignore" });
  return dir;
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows.
  }
}

function runCli(args, cwd = ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("1. canonical task ID regex is identical across packet schema, lease schema, governance, and task-isolation", () => {
  const packetSchema = JSON.parse(readFileSync(join(ROOT, "docs/schemas/task-packet.schema.json"), "utf8"));
  const leaseSchema = JSON.parse(readFileSync(join(ROOT, "docs/schemas/task-lease.schema.json"), "utf8"));

  const canonical = TASK_ID_RE.source;
  assert.equal(canonical, "^[A-Z0-9][A-Z0-9_-]{1,63}$");
  assert.equal(packetSchema.properties.id.pattern, canonical);
  assert.equal(leaseSchema.properties.taskId.pattern, canonical);

  const validIds = ["TASK-001", "BATCH_3", "A1", "TRAV-001"];
  const invalidIds = ["lowercase", "task-001", "TASK.001", "A", "../EVIL", "-BAD", "A B", "X".repeat(65)];

  for (const id of validIds) {
    assert.equal(isValidTaskId(id), true, `Expected valid ID '${id}'`);
    assert.equal(new RegExp(packetSchema.properties.id.pattern).test(id), true);
    assert.equal(new RegExp(leaseSchema.properties.taskId.pattern).test(id), true);
    const pktRes = validateTaskPacket({
      id,
      objective: "Test canonical ID",
      baseCommit: "0123456789abcdef0123456789abcdef01234567",
      status: "pending",
      dependencies: [],
      allowedPaths: ["src/**"],
      forbiddenPaths: [],
      riskTier: "B",
      acceptanceCriteria: ["Passes check"],
      verificationCommands: ["npm test"],
    });
    assert.equal(pktRes.ok, true, `Expected validateTaskPacket ok for '${id}'`);
  }

  for (const id of invalidIds) {
    assert.equal(isValidTaskId(id), false, `Expected invalid ID '${id}'`);
    assert.equal(new RegExp(packetSchema.properties.id.pattern).test(id), false);
    assert.equal(new RegExp(leaseSchema.properties.taskId.pattern).test(id), false);
    const pktRes = validateTaskPacket({
      id,
      objective: "Test invalid ID",
      baseCommit: "0123456789abcdef0123456789abcdef01234567",
      status: "pending",
      dependencies: [],
      allowedPaths: ["src/**"],
      forbiddenPaths: [],
      riskTier: "B",
      acceptanceCriteria: ["Fails check"],
      verificationCommands: ["npm test"],
    });
    assert.equal(pktRes.ok, false, `Expected validateTaskPacket fail for '${id}'`);
  }
});

test("2. parallel writer simulation: disjoint allowedPaths pass; overlapping allowed/shared block; sharedPaths edit without contractLock blocked", () => {
  const dir = makeTempRepo();
  try {
    // Disjoint allowedPaths pass
    assert.equal(createTask(dir, { taskId: "TASK-API", allowedPaths: ["src/api/**"] }).ok, true);
    assert.equal(createTask(dir, { taskId: "TASK-UI", allowedPaths: ["src/ui/**"] }).ok, true);
    const cApi = claimTask(dir, "TASK-API", { ownerId: "writer-api" });
    const cUi = claimTask(dir, "TASK-UI", { ownerId: "writer-ui" });
    assert.equal(cApi.ok, true);
    assert.equal(cUi.ok, true);

    // Overlapping allowedPaths blocked
    assert.equal(createTask(dir, { taskId: "TASK-API-DUP", allowedPaths: ["src/api/index.js"] }).ok, true);
    const cDup = claimTask(dir, "TASK-API-DUP", { ownerId: "writer-dup" });
    assert.equal(cDup.ok, false);
    assert.equal(cDup.code, ERROR_CODES.SHARED_PATH_CONFLICT);
    assert.equal(cDup.conflicts[0].paths[0].kind, "allowed");

    // Overlapping sharedPaths across two active tasks blocked (fail-closed)
    assert.equal(createTask(dir, { taskId: "TASK-SHARED-1", allowedPaths: ["README.md"], sharedPaths: ["package.json"] }).ok, true);
    assert.equal(createTask(dir, { taskId: "TASK-SHARED-2", allowedPaths: ["docs/**"], sharedPaths: ["package.json"] }).ok, true);
    const cShared1 = claimTask(dir, "TASK-SHARED-1", { ownerId: "writer-s1" });
    assert.equal(cShared1.ok, true);
    const cShared2 = claimTask(dir, "TASK-SHARED-2", { ownerId: "writer-s2" });
    assert.equal(cShared2.ok, false);
    assert.equal(cShared2.code, ERROR_CODES.SHARED_PATH_CONFLICT);
    assert.equal(cShared2.conflicts[0].paths[0].kind, "shared");

    // Modifying sharedPaths WITHOUT contractLock is blocked at markTaskReady
    const sShared1 = startTask(dir, "TASK-SHARED-1", { leaseToken: cShared1.lease.leaseToken });
    assert.equal(sShared1.ok, true);
    writeFileSync(join(sShared1.worktreeAbsPath, "package.json"), JSON.stringify({ name: "temp-batch3", version: "0.0.2" }, null, 2) + "\n", "utf8");
    const readyNoLock = markTaskReady(dir, "TASK-SHARED-1", { leaseToken: cShared1.lease.leaseToken });
    assert.equal(readyNoLock.ok, false);
    assert.equal(readyNoLock.code, ERROR_CODES.SHARED_PATH_CONTRACT_REQUIRED);

    // Modifying sharedPaths WITH explicit contractLock succeeds
    assert.equal(
      createTask(dir, {
        taskId: "TASK-CONTRACT",
        allowedPaths: ["src/contract/**"],
        sharedPaths: ["package-lock.json"],
        contractLock: true,
      }).ok,
      true,
    );
    const cContract = claimTask(dir, "TASK-CONTRACT", { ownerId: "contract-owner" });
    assert.equal(cContract.ok, true);
    const sContract = startTask(dir, "TASK-CONTRACT", { leaseToken: cContract.lease.leaseToken });
    assert.equal(sContract.ok, true);
    writeFileSync(join(sContract.worktreeAbsPath, "package-lock.json"), "{}\n", "utf8");
    const readyWithLock = markTaskReady(dir, "TASK-CONTRACT", { leaseToken: cContract.lease.leaseToken });
    assert.equal(readyWithLock.ok, true, `Expected contractLock task ready ok, got: ${JSON.stringify(readyWithLock)}`);
  } finally {
    cleanup(dir);
  }
});

test("3. integrateTask enforces builder !== reviewer on strict/team and stays safe on lite/local solo", () => {
  // 3a. strict / team mode: missing or equal reviewer fails closed; distinct reviewer passes
  const teamDir = makeTempRepo({ skeConfig: { version: 1, mode: "team", tier: "strict" } });
  try {
    createTask(teamDir, { taskId: "TASK-REV-TEAM", allowedPaths: ["src/api/**"] });
    const c = claimTask(teamDir, "TASK-REV-TEAM", { ownerId: "Builder-Agent" });
    const s = startTask(teamDir, "TASK-REV-TEAM", { leaseToken: c.lease.leaseToken });
    writeFileSync(join(s.worktreeAbsPath, "src", "api", "index.js"), "export const api = () => 'v2';\n", "utf8");
    execFileSync("git", ["add", "src/api/index.js"], { cwd: s.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: api v2"], { cwd: s.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(teamDir, "TASK-REV-TEAM", { leaseToken: c.lease.leaseToken }).ok, true);

    const noReviewer = integrateTask(teamDir, "TASK-REV-TEAM", { leaseToken: c.lease.leaseToken });
    assert.equal(noReviewer.ok, false);
    assert.equal(noReviewer.code, ERROR_CODES.REVIEWER_INDEPENDENCE_REQUIRED);

    const sameReviewer = integrateTask(teamDir, "TASK-REV-TEAM", {
      leaseToken: c.lease.leaseToken,
      reviewerAgent: "  builder-agent  ",
    });
    assert.equal(sameReviewer.ok, false);
    assert.equal(sameReviewer.code, ERROR_CODES.REVIEWER_INDEPENDENCE_REQUIRED);

    const distinctReviewer = integrateTask(teamDir, "TASK-REV-TEAM", {
      leaseToken: c.lease.leaseToken,
      reviewerAgent: "Reviewer-Agent",
      cleanupWorktree: true,
    });
    assert.equal(distinctReviewer.ok, true, `Expected distinct reviewer ok, got: ${JSON.stringify(distinctReviewer)}`);
    assert.equal(distinctReviewer.evidence.reviewerAgent, "Reviewer-Agent");
    assert.equal(distinctReviewer.evidence.reviewerStatus, "independent");
  } finally {
    cleanup(teamDir);
  }

  // 3b. lite / local solo mode: still works cleanly without forcing a second human
  const soloDir = makeTempRepo({ skeConfig: { version: 1, mode: "local", tier: "lite" } });
  try {
    createTask(soloDir, { taskId: "TASK-SOLO", allowedPaths: ["src/ui/**"] });
    const c = claimTask(soloDir, "TASK-SOLO", { ownerId: "solo-dev" });
    const s = startTask(soloDir, "TASK-SOLO", { leaseToken: c.lease.leaseToken });
    writeFileSync(join(s.worktreeAbsPath, "src", "ui", "index.js"), "export const ui = () => 'v2';\n", "utf8");
    execFileSync("git", ["add", "src/ui/index.js"], { cwd: s.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: ui v2"], { cwd: s.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(soloDir, "TASK-SOLO", { leaseToken: c.lease.leaseToken }).ok, true);

    const soloOk = integrateTask(soloDir, "TASK-SOLO", { leaseToken: c.lease.leaseToken, cleanupWorktree: true });
    assert.equal(soloOk.ok, true);
    assert.equal(soloOk.evidence.reviewerStatus, "unreviewed-solo");
  } finally {
    cleanup(soloDir);
  }
});

test("4. ske task summary --json is 100% read-only, has stderrBytes=0, and reports lease & conflict status", () => {
  const dir = makeTempRepo();
  try {
    const statePath = join(dir, ".handoff", "STATE.md");
    assert.equal(existsSync(statePath), false);

    createTask(dir, { taskId: "TASK-SUM-1", allowedPaths: ["src/api/**"], sharedPaths: ["package.json"] });
    createTask(dir, { taskId: "TASK-SUM-2", allowedPaths: ["src/ui/**"], sharedPaths: ["package.json"] });
    const c1 = claimTask(dir, "TASK-SUM-1", { ownerId: "agent-alpha", ttlMs: 60_000 });
    assert.equal(c1.ok, true);

    // Manually simulate an overlapping active task state on disk to verify conflict reporting.
    const t2StatePath = join(dir, ".handoff", "tasks", "TASK-SUM-2", "state.json");
    const t2State = JSON.parse(readFileSync(t2StatePath, "utf8"));
    t2State.status = "WORKING";
    t2State.ownerId = "agent-beta";
    writeFileSync(t2StatePath, JSON.stringify(t2State, null, 2) + "\n", "utf8");

    const cliRes = runCli(["task", "summary", "--root", dir, "--json"], dir);
    assert.equal(cliRes.status, 0);
    assert.equal(Buffer.byteLength(cliRes.stderr, "utf8"), 0, `Expected stderrBytes=0, got: ${cliRes.stderr}`);

    const summary = JSON.parse(cliRes.stdout);
    assert.equal(summary.ok, true);
    assert.equal(summary.readOnly, true);
    assert.equal(summary.total, 2);
    assert.equal(summary.activeCount, 2);
    assert.equal(summary.conflictCount, 1);
    assert.equal(summary.conflicts[0].paths[0].kind, "shared");
    assert.equal(summary.tasks.find((t) => t.taskId === "TASK-SUM-1").leaseStatus, "ACTIVE");
    assert.equal(summary.tasks.find((t) => t.taskId === "TASK-SUM-2").leaseStatus, "NONE");

    // Verify .handoff/STATE.md was NOT created or mutated
    assert.equal(existsSync(statePath), false);

    // Direct module call matches read-only contract
    const modRes = summarizeTasksHandoff(dir);
    assert.equal(modRes.readOnly, true);
    assert.equal(modRes.conflictCount, 1);
    assert.equal(existsSync(statePath), false);
  } finally {
    cleanup(dir);
  }
});

test("5. brownfield ske init preserves custom AGENTS.md and VERIFY.md byte-for-byte unless --force is passed", () => {
  const dir = makeTempRepo();
  try {
    const customAgents = "# Custom Repo Rules\nDo not touch my custom instructions.\n";
    const customVerify = "# Custom Verify\nRun custom-check-all.\n";
    writeFileSync(join(dir, "AGENTS.md"), customAgents, "utf8");
    writeFileSync(join(dir, "VERIFY.md"), customVerify, "utf8");

    const initDefault = runCli(["init", dir, "--mode", "local", "--tier", "standard", "--json"], tmpdir());
    assert.equal(initDefault.status, 0, initDefault.stderr || initDefault.stdout);
    const j1 = JSON.parse(initDefault.stdout);
    assert.equal(j1.ok, true);
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf8"), customAgents);
    assert.equal(readFileSync(join(dir, "VERIFY.md"), "utf8"), customVerify);
    assert.ok(j1.preservedCustom.includes("AGENTS.md"));
    assert.ok(j1.preservedCustom.includes("VERIFY.md"));
    assert.ok(existsSync(join(dir, ".ske", "proposed", "AGENTS.md")));
    assert.ok(existsSync(join(dir, ".ske", "proposed", "VERIFY.md")));
    assert.ok(j1.warnings.some((w) => w.includes("AGENTS.md") && w.includes("--force")));

    const initForce = runCli(["init", dir, "--mode", "local", "--tier", "standard", "--force", "--json"], tmpdir());
    assert.equal(initForce.status, 0, initForce.stderr || initForce.stdout);
    const j2 = JSON.parse(initForce.stdout);
    assert.equal(j2.ok, true);
    assert.ok(j2.overwritten.includes("AGENTS.md"));
    assert.ok(j2.overwritten.includes("VERIFY.md"));
    assert.notEqual(readFileSync(join(dir, "AGENTS.md"), "utf8"), customAgents);
    assert.match(readFileSync(join(dir, "AGENTS.md"), "utf8"), /ske-generated:/);
  } finally {
    cleanup(dir);
  }
});
