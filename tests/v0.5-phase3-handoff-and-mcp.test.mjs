// v0.5.0 Phase 3 regression tests:
// 1) End-to-End 4-step main loop (ske next -> ske handoff start -> ske verify -> ske handoff done)
// 2) Tier strict fail-closed on ske handoff done without passing verification
// 3) Full-loop MCP server contract (16 tools, read-only zero-write, traversal rejection)
// 4) Static macOS pipe safety (no process.exit( in new loop modules)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { handleJsonRpcMessage, TOOL_DEFINITIONS } from "../scripts/mcp-server.mjs";

const REPO_ROOT = resolve(".");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function makeTempGitRepo(prefix = "ske-p3-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["config", "user.name", "SKE Test"], { cwd: dir, encoding: "utf8" });
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "x.mjs"), "export const x = 1;\n", "utf8");
  spawnSync("git", ["add", "."], { cwd: dir, encoding: "utf8" });
  spawnSync("git", ["commit", "-m", "init"], { cwd: dir, encoding: "utf8" });
  return dir;
}

function buildSyntheticSecret() {
  // Dynamically assembled so the test file itself never contains a secret-like literal.
  const prefix = ["gh", "p_"].join("");
  const body = ["AbCdEf", "123456", "GhIjKl", "789012"].join("");
  return `${prefix}${body}`;
}

test("Phase 3: end-to-end 4-step main loop (next -> start -> verify -> done)", () => {
  const dir = makeTempGitRepo("ske-p3-loop-");
  try {
    const initRes = runSke(["init", dir, "--tier", "standard", "--mode", "local"], dir);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    // 1. Orient: ske next --json
    const nextRes = runSke(["next", "--json"], dir);
    assert.equal(nextRes.status, 0, nextRes.stderr || nextRes.stdout);
    assert.equal(nextRes.stderr.length, 0);
    const nextJson = JSON.parse(nextRes.stdout);
    assert.equal(nextJson.schemaVersion, 1);
    assert.equal(typeof nextJson.recommendedAction, "string");
    assert.ok(nextJson.recommendedAction.length > 0);
    assert.ok(Array.isArray(nextJson.recentLog));
    assert.ok(Array.isArray(nextJson.blockers));

    // 2. Start: ske handoff start
    const startRes = runSke(
      ["handoff", "start", "TASK-01", "--title", "Add feature X", "--allowed", "src/x.mjs", "--json"],
      dir,
    );
    assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);
    assert.equal(startRes.stderr.length, 0);
    const startJson = JSON.parse(startRes.stdout);
    assert.equal(startJson.schemaVersion, 1);
    assert.equal(startJson.ok, true);
    assert.ok(existsSync(join(dir, ".handoff", "tasks", "TASK-01.json")));
    assert.ok(existsSync(join(dir, ".handoff", "STATE.md")));
    const stateAfterStart = readFileSync(join(dir, ".handoff", "STATE.md"), "utf8");
    assert.match(stateAfterStart, /<!-- ske-generated: handoff-state -->/);
    assert.match(stateAfterStart, /TASK-01/);
    assert.ok(Math.ceil(stateAfterStart.length / 4) <= 120, `STATE.md too large: ${stateAfterStart.length} chars`);

    // 3a. Allowed edit -> ske verify --json passes
    writeFileSync(join(dir, "src", "x.mjs"), "export const x = 2;\n", "utf8");
    const verifyOkRes = runSke(["verify", "--json"], dir);
    assert.equal(verifyOkRes.status, 0, verifyOkRes.stderr || verifyOkRes.stdout);
    assert.equal(verifyOkRes.stderr.length, 0);
    const verifyOkJson = JSON.parse(verifyOkRes.stdout);
    assert.equal(verifyOkJson.schemaVersion, 1);
    assert.equal(verifyOkJson.ok, true);
    assert.ok(existsSync(join(dir, ".ske", "last-verify.json")));

    // 3b. Edit outside allowedPaths -> ske verify --json fails closed
    writeFileSync(join(dir, "src", "outside.mjs"), "export const y = 1;\n", "utf8");
    const verifyScopeFail = runSke(["verify", "--json"], dir);
    assert.notEqual(verifyScopeFail.status, 0);
    const scopeFailJson = JSON.parse(verifyScopeFail.stdout);
    assert.equal(scopeFailJson.ok, false);
    assert.equal(scopeFailJson.guard.ok, false);
    assert.ok(scopeFailJson.guard.violations.some((v) => v.reason === "outside_allowed_paths"));
    rmSync(join(dir, "src", "outside.mjs"), { force: true });

    // 3c. Synthetic dynamic secret -> ske verify --json fails closed
    const dynSecret = buildSyntheticSecret();
    writeFileSync(join(dir, "src", "x.mjs"), `export const x = "${dynSecret}";\n`, "utf8");
    const verifySecretFail = runSke(["verify", "--json"], dir);
    assert.notEqual(verifySecretFail.status, 0);
    const secretFailJson = JSON.parse(verifySecretFail.stdout);
    assert.equal(secretFailJson.ok, false);
    assert.equal(secretFailJson.secretScan.ok, false);
    assert.ok(secretFailJson.secretScan.findings.length > 0);
    assert.ok(!verifySecretFail.stdout.includes(dynSecret), "raw secret must never be echoed");

    // 3d. Clean up -> verify passes again
    writeFileSync(join(dir, "src", "x.mjs"), "export const x = 3;\n", "utf8");
    const verifyCleanRes = runSke(["verify", "--json"], dir);
    assert.equal(verifyCleanRes.status, 0, verifyCleanRes.stderr || verifyCleanRes.stdout);

    // 4. Closeout: ske handoff done
    const doneRes = runSke(["handoff", "done", "TASK-01", "--summary", "Implemented X", "--json"], dir);
    assert.equal(doneRes.status, 0, doneRes.stderr || doneRes.stdout);
    assert.equal(doneRes.stderr.length, 0);
    const doneJson = JSON.parse(doneRes.stdout);
    assert.equal(doneJson.schemaVersion, 1);
    assert.equal(doneJson.ok, true);
    assert.equal(doneJson.task.status, "DONE");
    const logText = readFileSync(join(dir, ".handoff", "LOG.md"), "utf8");
    assert.match(logText, /TASK-01/);
    assert.match(logText, /Implemented X/);
    const stateAfterDone = readFileSync(join(dir, ".handoff", "STATE.md"), "utf8");
    assert.match(stateAfterDone, /active_task: null/);
    assert.ok(Math.ceil(stateAfterDone.length / 4) <= 120);

    // Traversal rejection on CLI --allowed
    const travRes = runSke(["handoff", "start", "TASK-BAD", "--title", "Bad", "--allowed", "../outside", "--json"], dir);
    assert.notEqual(travRes.status, 0);
    const travJson = JSON.parse(travRes.stdout);
    assert.equal(travJson.ok, false);
    assert.equal(travJson.schemaVersion, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 3: tier strict fails closed on ske handoff done without passing verify", () => {
  const dir = makeTempGitRepo("ske-p3-strict-");
  try {
    const initRes = runSke(["init", dir, "--tier", "strict", "--mode", "local"], dir);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    const startRes = runSke(["handoff", "start", "STRICT-01", "--title", "Strict task", "--json"], dir);
    assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);

    const doneFail = runSke(["handoff", "done", "STRICT-01", "--summary", "Premature done", "--json"], dir);
    assert.notEqual(doneFail.status, 0);
    const doneFailJson = JSON.parse(doneFail.stdout);
    assert.equal(doneFailJson.ok, false);
    assert.equal(doneFailJson.errorCode, "VERIFICATION_REQUIRED");

    const doneOverride = runSke(
      ["handoff", "done", "STRICT-01", "--summary", "Override done", "--allow-unverified", "--json"],
      dir,
    );
    assert.equal(doneOverride.status, 0, doneOverride.stderr || doneOverride.stdout);
    const logText = readFileSync(join(dir, ".handoff", "LOG.md"), "utf8");
    assert.match(logText, /ALLOW_UNVERIFIED/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 3: full-loop MCP server contract, read-only guarantee, and traversal rejection", () => {
  const names = TOOL_DEFINITIONS.map((t) => t.name);
  const expectedNew = [
    "ske_next",
    "ske_check",
    "ske_secret_scan",
    "ske_handoff_status",
    "ske_docs_status",
    "ske_review_diff",
    "ske_verify",
    "ske_handoff_start",
    "ske_handoff_done",
    "ske_handoff_sync",
  ];
  for (const name of expectedNew) {
    assert.ok(names.includes(name), `Missing MCP tool: ${name}`);
  }
  assert.ok(names.length >= 16);

  const dir = makeTempGitRepo("ske-p3-mcp-");
  try {
    // Read-only tools must NOT create .ske/ or .handoff/
    const roTools = ["ske_next", "ske_handoff_status", "ske_secret_scan"];
    for (const tool of roTools) {
      const resp = handleJsonRpcMessage(
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: {} } },
        dir,
      );
      assert.ok(resp.result, `tool ${tool} should return result`);
      assert.equal(resp.result.structuredContent.schemaVersion, 1);
      assert.equal(existsSync(join(dir, ".ske")), false, `${tool} must not create .ske/`);
      assert.equal(existsSync(join(dir, ".handoff")), false, `${tool} must not create .handoff/`);
    }

    // Traversal rejection on MCP tools
    const travStart = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ske_handoff_start", arguments: { id: "T1", title: "Test", allowedPaths: ["../outside"] } },
      },
      dir,
    );
    assert.ok(travStart.error, "MCP ske_handoff_start must reject ../outside");

    const travScan = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "ske_secret_scan", arguments: { files: ["../outside"] } },
      },
      dir,
    );
    assert.ok(travScan.error, "MCP ske_secret_scan must reject ../outside");

    // Scoped loop through MCP
    const startResp = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "ske_handoff_start", arguments: { id: "MCP-01", title: "MCP loop", allowedPaths: ["src/x.mjs"] } },
      },
      dir,
    );
    assert.equal(startResp.result.structuredContent.ok, true);
    assert.equal(startResp.result.structuredContent.schemaVersion, 1);

    const verifyResp = handleJsonRpcMessage(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "ske_verify", arguments: {} } },
      dir,
    );
    assert.equal(verifyResp.result.structuredContent.ok, true);
    assert.equal(verifyResp.result.structuredContent.schemaVersion, 1);

    const doneResp = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "ske_handoff_done", arguments: { id: "MCP-01", summary: "Closed via MCP" } },
      },
      dir,
    );
    assert.equal(doneResp.result.structuredContent.ok, true);
    assert.equal(doneResp.result.structuredContent.schemaVersion, 1);

    const syncResp = handleJsonRpcMessage(
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "ske_handoff_sync", arguments: {} } },
      dir,
    );
    assert.equal(syncResp.result.structuredContent.ok, true);
    assert.equal(syncResp.result.structuredContent.schemaVersion, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 3: static macOS pipe safety — no process.exit( in new loop modules", () => {
  const files = [
    "scripts/handoff-engine.mjs",
    "scripts/commands/handoff.mjs",
    "scripts/commands/verify.mjs",
  ];
  for (const rel of files) {
    const text = readFileSync(join(REPO_ROOT, rel), "utf8");
    assert.equal(text.includes("process.exit("), false, `${rel} must not call process.exit(`);
  }
});
