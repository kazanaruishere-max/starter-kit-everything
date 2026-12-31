import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { handleJsonRpcMessage } from "../scripts/mcp-server.mjs";
import {
  claimTask,
  createTask,
  ERROR_CODES,
  getTaskStatus,
  integrateTask,
  markTaskReady,
  reclaimTask,
  releaseTask,
  startTask,
} from "../scripts/task-isolation.mjs";

function git(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr}`);
  return res.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempRepo(prefix = "ske-loop-hard-") {
  const root = mkdtempSync(join(tmpdir(), prefix));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
  writeRel(root, "package.json", JSON.stringify({ name: "loop-fixture", version: "1.0.0", type: "module" }, null, 2));
  writeRel(root, "src/app.mjs", "export function greet() { return 'hi'; }\n");
  writeRel(root, "src/other.mjs", 'import { greet } from "./app.mjs";\nexport function run() { return greet(); }\n');
  writeRel(root, "ske.config.json", JSON.stringify({ schemaVersion: 1, mode: "local", tier: "lite" }, null, 2));
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "init fixture"]);
  return root;
}

function buildLowEntropySyntheticPrivateKeyHeader() {
  // Dynamically assembled low-entropy PEM header so gitleaks does not flag test source.
  return ["-----", "BEGIN ", "RSA ", "PRIVATE ", "KEY", "-----"].join("");
}

test("1. integrateTask aborts merge fail-closed on synthetic secret and keeps repo clean", () => {
  const root = makeTempRepo("ske-int-sec-");
  try {
    assert.equal(createTask(root, { taskId: "TASK-SEC-01", allowedPaths: ["src/**"] }).ok, true);
    const claimed = claimTask(root, "TASK-SEC-01", { ownerId: "builder-a" });
    assert.equal(claimed.ok, true);
    const token = claimed.lease.leaseToken;

    const started = startTask(root, "TASK-SEC-01", { leaseToken: token });
    assert.equal(started.ok, true);

    const syntheticHeader = buildLowEntropySyntheticPrivateKeyHeader();
    writeRel(started.worktreeAbsPath, "src/leak.txt", `${syntheticHeader}\nnot-a-real-pem\n`);
    git(started.worktreeAbsPath, ["add", "src/leak.txt"]);
    git(started.worktreeAbsPath, ["commit", "-m", "add synthetic fixture"]);

    const ready = markTaskReady(root, "TASK-SEC-01", { leaseToken: token, command: "manual", exitCode: 0, status: "PASS" });
    assert.equal(ready.ok, true);

    const integrated = integrateTask(root, "TASK-SEC-01", { leaseToken: token });
    assert.equal(integrated.ok, false);
    assert.equal(integrated.code, ERROR_CODES.SECRET_DETECTED);
    assert.ok(Array.isArray(integrated.findings) && integrated.findings.length >= 1);

    // Ensure no leftover merge state, leaked file absent, and repo stays clean (excluding .handoff/ runtime).
    assert.equal(existsSync(join(root, ".git", "MERGE_HEAD")), false);
    assert.equal(existsSync(join(root, "src/leak.txt")), false);
    const nonRuntimeStatus = git(root, ["status", "--porcelain"])
      .split(/\r?\n/)
      .filter((line) => line && !line.trim().endsWith(".handoff/") && !line.includes(".handoff/tasks/") && !line.includes(".handoff/worktrees/"));
    assert.deepEqual(nonRuntimeStatus, []);
    const status = getTaskStatus(root, "TASK-SEC-01");
    assert.equal(status.state.status, "WORKING");
    assert.equal(status.state.verificationStatus, "FAIL");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("2. reclaimTask fails closed when holderPid is alive and succeeds only with forceReclaim", async () => {
  const root = makeTempRepo("ske-reclaim-");
  try {
    assert.equal(createTask(root, { taskId: "TASK-ALIVE-01", allowedPaths: ["src/**"] }).ok, true);
    const claimed = claimTask(root, "TASK-ALIVE-01", { ownerId: "alive-agent", ttlMs: 30 });
    assert.equal(claimed.ok, true);
    assert.equal(claimed.lease.holderPid, process.pid);

    await new Promise((r) => setTimeout(r, 60));

    // Default reclaim must fail closed because process.pid is alive.
    const denied = reclaimTask(root, "TASK-ALIVE-01", { ownerId: "rival-agent", ttlMs: 60_000 });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, ERROR_CODES.LEASE_HOLDER_ALIVE);
    assert.equal(denied.holderPid, process.pid);

    // Explicit forceReclaim succeeds and records previousHolderAlive + warning.
    const forced = reclaimTask(root, "TASK-ALIVE-01", {
      ownerId: "operator-agent",
      ttlMs: 60_000,
      forceReclaim: true,
    });
    assert.equal(forced.ok, true);
    assert.equal(forced.previousHolderAlive, true);
    assert.match(forced.warning, /--force-reclaim/);
    assert.notEqual(forced.lease.leaseToken, claimed.lease.leaseToken);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("3. maxAttempts transitions task to BLOCKED and rejects further attempts", () => {
  const root = makeTempRepo("ske-max-att-");
  try {
    const created = createTask(root, { taskId: "TASK-RETRY-01", allowedPaths: ["src/**"], maxAttempts: 2 });
    assert.equal(created.ok, true);
    assert.equal(created.task.maxAttempts, 2);

    // Attempt 1
    const c1 = claimTask(root, "TASK-RETRY-01", { ownerId: "agent-1" });
    assert.equal(c1.ok, true);
    assert.equal(c1.state.attempts, 1);
    assert.equal(releaseTask(root, "TASK-RETRY-01", { leaseToken: c1.lease.leaseToken }).ok, true);

    // Attempt 2 (reaches cap, still allowed to finish attempt 2)
    const c2 = claimTask(root, "TASK-RETRY-01", { ownerId: "agent-2" });
    assert.equal(c2.ok, true);
    assert.equal(c2.state.attempts, 2);
    assert.equal(releaseTask(root, "TASK-RETRY-01", { leaseToken: c2.lease.leaseToken }).ok, true);

    // Attempt 3 must fail closed and transition to BLOCKED.
    const c3 = claimTask(root, "TASK-RETRY-01", { ownerId: "agent-3" });
    assert.equal(c3.ok, false);
    assert.equal(c3.code, ERROR_CODES.MAX_ATTEMPTS_EXCEEDED);
    const status = getTaskStatus(root, "TASK-RETRY-01");
    assert.equal(status.state.status, "BLOCKED");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("4. MCP server enforces path safety on ske_impact and stays zero-write without .ske/", () => {
  const root = makeTempRepo("ske-mcp-audit-");
  try {
    assert.equal(existsSync(join(root, ".ske")), false);

    // Path traversal rejected on ske_impact files[]
    const traversal = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "ske_impact", arguments: { files: ["../outside.mjs"] } },
      },
      root,
    );
    assert.equal(traversal.error.code, -32602);
    assert.match(traversal.error.message, /ske_impact/);

    // Leading dash rejected on ske_impact baseCommit
    const dashRef = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ske_impact", arguments: { baseCommit: "--exec=evil" } },
      },
      root,
    );
    assert.equal(dashRef.error.code, -32602);

    // Valid ske_impact call succeeds without creating .ske/
    const impactOk = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "ske_impact", arguments: { files: ["src/app.mjs"] } },
      },
      root,
    );
    assert.equal(impactOk.result.structuredContent.ok, true);
    assert.deepEqual(impactOk.result.structuredContent.directDependents, ["src/other.mjs"]);
    assert.equal(existsSync(join(root, ".ske")), false, "ske_impact must remain read-only under MCP");

    // Valid ske_adopt call also remains zero-write without creating .ske/
    const adoptOk = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "ske_adopt", arguments: {} },
      },
      root,
    );
    assert.equal(adoptOk.result.structuredContent.readOnly, true);
    assert.equal(existsSync(join(root, ".ske")), false, "ske_adopt must remain read-only under MCP");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("5. task-packet schema accepts optional maxAttempts integer >= 1", () => {
  const schemaPath = join(process.cwd(), "docs/schemas/task-packet.schema.json");
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  assert.deepEqual(schema.properties.maxAttempts, {
    type: "integer",
    minimum: 1,
    description: "Optional maximum number of attempts before the task transitions to BLOCKED.",
  });
});
