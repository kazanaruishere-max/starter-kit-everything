import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  claimTask,
  createTask,
  ERROR_CODES,
  getTaskStatus,
  heartbeatTask,
  INTEGRATION_LOCK_REL,
  integrateTask,
  isValidTaskId,
  listTasks,
  markTaskReady,
  migrateLegacyTask,
  patternsOverlap,
  reclaimTask,
  releaseTask,
  startTask,
  validateIsolatedTasks,
  withIntegrationLock,
} from "../scripts/task-isolation.mjs";
import { evaluateNext } from "../scripts/next.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_CLI = join(ROOT, "scripts/ske.mjs");

function makeTempRepo() {
  const rawDir = mkdtempSync(join(tmpdir(), "ske-task-iso-"));
  const dir = realpathSync(rawDir);
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir, stdio: "ignore" });
  mkdirSync(join(dir, "src", "auth"), { recursive: true });
  mkdirSync(join(dir, "src", "billing"), { recursive: true });
  writeFileSync(join(dir, "README.md"), "# Temp Repo\n", "utf8");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "temp", version: "0.0.1" }, null, 2) + "\n", "utf8");
  writeFileSync(join(dir, "src", "auth", "login.js"), "export const login = () => 'v1';\n", "utf8");
  writeFileSync(join(dir, "src", "billing", "invoice.js"), "export const invoice = () => 'v1';\n", "utf8");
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

function runCliAsync(args, cwd) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [SKE_CLI, ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("close", (code) => {
      resolvePromise({ code, stdout, stderr });
    });
  });
}

test("1. real concurrent race: multiple Node processes claim same task, exactly 1 wins", async () => {
  const dir = makeTempRepo();
  try {
    const created = createTask(dir, { taskId: "TASK-RACE", title: "Race test", allowedPaths: ["src/auth/**"] });
    assert.equal(created.ok, true);

    const results = await Promise.all([
      runCliAsync(["task", "claim", "TASK-RACE", "--owner", "agent-a", "--root", dir, "--json"], dir),
      runCliAsync(["task", "claim", "TASK-RACE", "--owner", "agent-b", "--root", dir, "--json"], dir),
      runCliAsync(["task", "claim", "TASK-RACE", "--owner", "agent-c", "--root", dir, "--json"], dir),
    ]);

    const parsed = results.map((r) => ({ code: r.code, json: JSON.parse(r.stdout) }));
    const winners = parsed.filter((p) => p.code === 0 && p.json.ok);
    const losers = parsed.filter((p) => p.code !== 0 && !p.json.ok);

    assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${winners.length}`);
    assert.equal(losers.length, 2, `Expected 2 losers, got ${losers.length}`);
    for (const l of losers) {
      assert.ok(
        [ERROR_CODES.TASK_LOCKED, ERROR_CODES.INVALID_TRANSITION].includes(l.json.code),
        `Unexpected loser error code: ${l.json.code}`,
      );
    }

    const status = getTaskStatus(dir, "TASK-RACE");
    assert.equal(status.ok, true);
    assert.equal(status.state.status, "LEASED");
    assert.equal(status.lease.leaseToken, winners[0].json.lease.leaseToken);
  } finally {
    cleanup(dir);
  }
});

test("2. lease token fencing rejects wrong token across heartbeat, ready, release, and integrate", () => {
  const dir = makeTempRepo();
  try {
    assert.equal(createTask(dir, { taskId: "TASK-FENCE", allowedPaths: ["src/auth/**"] }).ok, true);
    const claimed = claimTask(dir, "TASK-FENCE", { ownerId: "agent-1" });
    assert.equal(claimed.ok, true);
    const goodToken = claimed.lease.leaseToken;
    const wrongId = randomUUID();

    assert.equal(heartbeatTask(dir, "TASK-FENCE", { leaseToken: wrongId }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);
    assert.equal(startTask(dir, "TASK-FENCE", { leaseToken: wrongId }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);
    assert.equal(markTaskReady(dir, "TASK-FENCE", { leaseToken: wrongId }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);
    assert.equal(releaseTask(dir, "TASK-FENCE", { leaseToken: wrongId }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);
    assert.equal(integrateTask(dir, "TASK-FENCE", { leaseToken: wrongId }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);

    const status = getTaskStatus(dir, "TASK-FENCE");
    assert.equal(status.state.status, "LEASED");
    assert.equal(status.lease.leaseToken, goodToken);
  } finally {
    cleanup(dir);
  }
});

test("3. TTL expiry rejects old owner and reclaim issues new UUID token recording previousOwner", async () => {
  const dir = makeTempRepo();
  try {
    assert.equal(createTask(dir, { taskId: "TASK-TTL", allowedPaths: ["src/auth/**"] }).ok, true);
    const claimed = claimTask(dir, "TASK-TTL", { ownerId: "stale-agent", ttlMs: 30 });
    assert.equal(claimed.ok, true);
    const oldToken = claimed.lease.leaseToken;

    await new Promise((r) => setTimeout(r, 60));

    assert.equal(heartbeatTask(dir, "TASK-TTL", { leaseToken: oldToken }).code, ERROR_CODES.LEASE_EXPIRED);
    assert.equal(startTask(dir, "TASK-TTL", { leaseToken: oldToken }).code, ERROR_CODES.LEASE_EXPIRED);

    const reclaimed = reclaimTask(dir, "TASK-TTL", { ownerId: "new-agent", ttlMs: 60_000, forceReclaim: true });
    assert.equal(reclaimed.ok, true);
    assert.notEqual(reclaimed.lease.leaseToken, oldToken);
    assert.equal(reclaimed.lease.previousOwner, "stale-agent");
    assert.ok(reclaimed.lease.recoveredAt);

    // Old token stays rejected even after reclaim
    assert.equal(heartbeatTask(dir, "TASK-TTL", { leaseToken: oldToken }).code, ERROR_CODES.LEASE_TOKEN_MISMATCH);
    assert.equal(heartbeatTask(dir, "TASK-TTL", { leaseToken: reclaimed.lease.leaseToken }).ok, true);
  } finally {
    cleanup(dir);
  }
});

test("4. sharedPaths & allowedPaths conflict detection (exact, prefix, glob)", () => {
  assert.equal(patternsOverlap("package.json", "package.json"), true);
  assert.equal(patternsOverlap("src/auth", "src/auth/login.js"), true);
  assert.equal(patternsOverlap("src/shared/**", "src/shared/utils/a.js"), true);
  assert.equal(patternsOverlap("src/auth/**", "src/billing/**"), false);

  const dir = makeTempRepo();
  try {
    createTask(dir, { taskId: "TASK-A", allowedPaths: ["src/auth"], sharedPaths: ["package.json"] });
    createTask(dir, { taskId: "TASK-B", allowedPaths: ["src/auth/login.js"] });
    createTask(dir, { taskId: "TASK-C", allowedPaths: ["src/billing/**"], sharedPaths: ["package.json"] });

    const claimA = claimTask(dir, "TASK-A", { ownerId: "a" });
    assert.equal(claimA.ok, true);

    const claimB = claimTask(dir, "TASK-B", { ownerId: "b" });
    assert.equal(claimB.ok, false);
    assert.equal(claimB.code, ERROR_CODES.SHARED_PATH_CONFLICT);

    const claimC = claimTask(dir, "TASK-C", { ownerId: "c" });
    assert.equal(claimC.ok, false);
    assert.equal(claimC.code, ERROR_CODES.SHARED_PATH_CONFLICT);

    assert.equal(releaseTask(dir, "TASK-A", { leaseToken: claimA.lease.leaseToken }).ok, true);
    assert.equal(claimB.code, ERROR_CODES.SHARED_PATH_CONFLICT);
    assert.equal(claimTask(dir, "TASK-B", { ownerId: "b" }).ok, true);
  } finally {
    cleanup(dir);
  }
});

test("5. worktree isolation & ALLOWED_PATH_VIOLATION guard", () => {
  const dir = makeTempRepo();
  try {
    createTask(dir, { taskId: "TASK-AUTH", allowedPaths: ["src/auth/**"] });
    createTask(dir, { taskId: "TASK-BILL", allowedPaths: ["src/billing/**"] });

    const c1 = claimTask(dir, "TASK-AUTH", { ownerId: "a1" });
    const c2 = claimTask(dir, "TASK-BILL", { ownerId: "a2" });
    assert.equal(c1.ok, true);
    assert.equal(c2.ok, true);

    const s1 = startTask(dir, "TASK-AUTH", { leaseToken: c1.lease.leaseToken });
    const s2 = startTask(dir, "TASK-BILL", { leaseToken: c2.lease.leaseToken });
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.equal(s1.state.branch, "ske/TASK-AUTH");
    assert.equal(s2.state.branch, "ske/TASK-BILL");
    assert.ok(existsSync(s1.worktreeAbsPath));
    assert.ok(existsSync(s2.worktreeAbsPath));

    // Modify out-of-scope file in TASK-AUTH worktree
    writeFileSync(join(s1.worktreeAbsPath, "README.md"), "# Out of scope\n", "utf8");
    const badReady = markTaskReady(dir, "TASK-AUTH", { leaseToken: c1.lease.leaseToken });
    assert.equal(badReady.ok, false);
    assert.equal(badReady.code, ERROR_CODES.ALLOWED_PATH_VIOLATION);

    // Worktree directory must not appear as untracked in git status
    const statusOut = execFileSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8" });
    assert.ok(!statusOut.includes(".handoff/worktrees"), `Worktree dir leaked into git status:\n${statusOut}`);
  } finally {
    cleanup(dir);
  }
});

test("6. serial integration: PASS with verify-cmd, UNVERIFIED without, FAIL rollback, conflict abort, LOCK_BUSY", () => {
  const dir = makeTempRepo();
  try {
    // 6a. Clean merge + passing verify-cmd -> INTEGRATED + PASS
    createTask(dir, { taskId: "TASK-OK", allowedPaths: ["src/auth/**"] });
    const cOk = claimTask(dir, "TASK-OK", { ownerId: "a" });
    const sOk = startTask(dir, "TASK-OK", { leaseToken: cOk.lease.leaseToken });
    writeFileSync(join(sOk.worktreeAbsPath, "src", "auth", "login.js"), "export const login = () => 'v2';\n", "utf8");
    execFileSync("git", ["add", "src/auth/login.js"], { cwd: sOk.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: update login"], { cwd: sOk.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(dir, "TASK-OK", { leaseToken: cOk.lease.leaseToken }).ok, true);

    // Lock busy check
    const busyRes = withIntegrationLock(dir, () => {
      return integrateTask(dir, "TASK-OK", { leaseToken: cOk.lease.leaseToken });
    });
    assert.equal(busyRes.code, ERROR_CODES.LOCK_BUSY);
    assert.equal(existsSync(join(dir, ...INTEGRATION_LOCK_REL.split("/"))), false);

    const intOk = integrateTask(dir, "TASK-OK", {
      leaseToken: cOk.lease.leaseToken,
      verifyCmd: `node -e "process.exit(0)"`,
      cleanupWorktree: true,
    });
    assert.equal(intOk.ok, true, `Expected intOk.ok true, got: ${JSON.stringify(intOk)}`);
    assert.equal(intOk.state.status, "INTEGRATED");
    assert.equal(intOk.verificationStatus, "PASS");
    assert.equal(intOk.evidence.commit, intOk.integratedCommit);
    assert.equal(existsSync(join(dir, ".handoff/tasks/TASK-OK/lease.json")), false);

    // 6b. Without verify-cmd -> honest UNVERIFIED (never PASS)
    createTask(dir, { taskId: "TASK-UNV", allowedPaths: ["src/billing/**"] });
    const cUnv = claimTask(dir, "TASK-UNV", { ownerId: "b" });
    const sUnv = startTask(dir, "TASK-UNV", { leaseToken: cUnv.lease.leaseToken });
    writeFileSync(join(sUnv.worktreeAbsPath, "src", "billing", "invoice.js"), "export const invoice = () => 'v2';\n", "utf8");
    execFileSync("git", ["add", "src/billing/invoice.js"], { cwd: sUnv.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: update invoice"], { cwd: sUnv.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(dir, "TASK-UNV", { leaseToken: cUnv.lease.leaseToken }).ok, true);
    const intUnv = integrateTask(dir, "TASK-UNV", { leaseToken: cUnv.lease.leaseToken, cleanupWorktree: true });
    assert.equal(intUnv.ok, true);
    assert.equal(intUnv.verificationStatus, "UNVERIFIED");
    assert.equal(intUnv.evidence.status, "UNVERIFIED");

    // 6c. Failing verify-cmd -> INTEGRATION_FAILED and clean abort
    createTask(dir, { taskId: "TASK-FAIL", allowedPaths: ["src/auth/**"] });
    const cFail = claimTask(dir, "TASK-FAIL", { ownerId: "c" });
    const sFail = startTask(dir, "TASK-FAIL", { leaseToken: cFail.lease.leaseToken });
    writeFileSync(join(sFail.worktreeAbsPath, "src", "auth", "login.js"), "export const login = () => 'broken';\n", "utf8");
    execFileSync("git", ["add", "src/auth/login.js"], { cwd: sFail.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: break login"], { cwd: sFail.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(dir, "TASK-FAIL", { leaseToken: cFail.lease.leaseToken }).ok, true);
    const intFail = integrateTask(dir, "TASK-FAIL", {
      leaseToken: cFail.lease.leaseToken,
      verifyCmd: `node -e "process.exit(1)"`,
    });
    assert.equal(intFail.ok, false);
    assert.equal(intFail.code, ERROR_CODES.INTEGRATION_FAILED);
    assert.ok(readFileSync(join(dir, "src/auth/login.js"), "utf8").includes("v2"));
    assert.equal(releaseTask(dir, "TASK-FAIL", { leaseToken: cFail.lease.leaseToken, cleanupWorktree: true }).ok, true);

    // 6d. Merge conflict -> WORKTREE_CONFLICT + clean merge --abort
    createTask(dir, { taskId: "TASK-CONF", allowedPaths: ["src/auth/**"] });
    const cConf = claimTask(dir, "TASK-CONF", { ownerId: "d" });
    const sConf = startTask(dir, "TASK-CONF", { leaseToken: cConf.lease.leaseToken });
    writeFileSync(join(sConf.worktreeAbsPath, "src", "auth", "login.js"), "export const login = () => 'from-branch';\n", "utf8");
    execFileSync("git", ["add", "src/auth/login.js"], { cwd: sConf.worktreeAbsPath, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: branch login"], { cwd: sConf.worktreeAbsPath, stdio: "ignore" });
    assert.equal(markTaskReady(dir, "TASK-CONF", { leaseToken: cConf.lease.leaseToken }).ok, true);
    // Diverge main
    writeFileSync(join(dir, "src", "auth", "login.js"), "export const login = () => 'from-main';\n", "utf8");
    execFileSync("git", ["add", "src/auth/login.js"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "feat: main login"], { cwd: dir, stdio: "ignore" });

    const intConf = integrateTask(dir, "TASK-CONF", { leaseToken: cConf.lease.leaseToken });
    assert.equal(intConf.ok, false);
    assert.equal(intConf.code, ERROR_CODES.WORKTREE_CONFLICT);
    const cleanAfter = execFileSync("git", ["status", "--porcelain", "-uall"], { cwd: dir, encoding: "utf8" })
      .split(/\r?\n/)
      .filter((l) => l && !l.slice(3).startsWith(".handoff/tasks/"))
      .join("\n");
    assert.equal(cleanAfter.trim(), "");
  } finally {
    cleanup(dir);
  }
});

test("7. security & containment rejects malicious TASK-ID and path traversal", () => {
  for (const bad of ["../evil", "-rf", "a b", "task;id", "a/b", "a\\b", "lowercase"]) {
    assert.equal(isValidTaskId(bad), false, `Expected '${bad}' to be rejected`);
  }
  const dir = makeTempRepo();
  try {
    assert.equal(createTask(dir, { taskId: "../EVIL", allowedPaths: ["src/**"] }).code, ERROR_CODES.INVALID_TASK_MANIFEST);
    assert.equal(createTask(dir, { taskId: "TASK-TRAV", allowedPaths: ["../secret"] }).code, ERROR_CODES.INVALID_TASK_MANIFEST);
    assert.equal(createTask(dir, { taskId: "TASK-ABS", allowedPaths: ["/etc/passwd"] }).code, ERROR_CODES.INVALID_TASK_MANIFEST);
    assert.equal(createTask(dir, { taskId: "TASK-REF", allowedPaths: ["src/**"], baseBranch: "--exec=evil" }).code, ERROR_CODES.INVALID_TASK_MANIFEST);
  } finally {
    cleanup(dir);
  }
});

test("8. legacy v0.2.0 compatibility: read-only detection and non-destructive opt-in migrate", () => {
  const dir = makeTempRepo();
  try {
    const tasksDir = join(dir, ".handoff", "tasks");
    mkdirSync(tasksDir, { recursive: true });
    const legacyPath = join(tasksDir, "TASK-001.json");
    writeFileSync(legacyPath, JSON.stringify({
      id: "TASK-001",
      objective: "Legacy task",
      allowedPaths: ["src/**"],
      baseCommit: "0123456789abcdef0123456789abcdef01234567",
      acceptanceCriteria: ["Passes tests"],
    }, null, 2), "utf8");

    const listed = listTasks(dir);
    assert.equal(listed.legacyTasks.length, 1);
    assert.equal(listed.legacyTasks[0].taskId, "TASK-001");

    const val = validateIsolatedTasks(dir);
    assert.equal(val.ok, true);

    const nextRes = evaluateNext(dir);
    assert.equal(nextRes.ok, true);

    const migrated = migrateLegacyTask(dir, "TASK-001");
    assert.equal(migrated.ok, true);
    assert.equal(migrated.legacyPreserved, true);
    assert.equal(existsSync(legacyPath), true, "Legacy file must not be deleted");
    assert.equal(existsSync(join(tasksDir, "TASK-001", "task.json")), true);
    assert.equal(existsSync(join(tasksDir, "TASK-001", "state.json")), true);

    // Second migrate refuses to overwrite
    assert.equal(migrateLegacyTask(dir, "TASK-001").ok, false);
  } finally {
    cleanup(dir);
  }
});
