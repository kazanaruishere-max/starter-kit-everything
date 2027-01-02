// Regression tests for v0.5.1 pre-dogfood hardening:
//   1. Evidence freshness binding & honest verify reporting
//   2. .handoff/.lock concurrency, stale-lock recovery, & idempotency
//   3. Config security (customRiskPaths traversal, case-insensitive Tier D, unknown fields)
//   4. Strict --json error envelope (stderrBytes === 0, schemaVersion: 1)
//   5. MCP error semantics (isError: true + structured errorDetail)
//   6. Brownfield ske init summary (detectedCommands, unsetCommands, createdFiles, preservedFiles)

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { isSensitiveTierDPath } from "../scripts/governance.mjs";
import {
  doneHandoffTask,
  HANDOFF_LOCK_REL,
  HANDOFF_LOG_REL,
  startHandoffTask,
  syncHandoffState,
} from "../scripts/handoff-engine.mjs";
import { formatInitReport, initProject } from "../scripts/init.mjs";
import { handleJsonRpcMessage } from "../scripts/mcp-server.mjs";
import {
  detectUnknownConfigFields,
  validateCustomRiskPaths,
} from "../scripts/tier-config.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTempGitRepo(prefix = "ske-v051-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  };
  git("init", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test User");
  writeFileSync(join(dir, "app.js"), "export const ok = true;\n", "utf8");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "tmp-app", scripts: { test: "node -e \"process.exit(0)\"" } }, null, 2),
    "utf8",
  );
  git("add", "app.js", "package.json");
  git("commit", "-m", "chore: initial commit");
  return dir;
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

function runSkeAsync(args, cwd) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [SKE_BIN, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => resolvePromise({ status: code, stdout, stderr }));
  });
}

test("1. Evidence freshness binding: stale verify blocked on strict and verify reports honest checks", () => {
  const dir = makeTempGitRepo("ske-v051-stale-");
  try {
    const init = initProject(dir, { tier: "strict", mode: "local" });
    assert.equal(init.ok, true);

    const startRes = startHandoffTask(dir, { id: "TASK-1", title: "Test freshness", allowedPaths: ["app.js"] });
    assert.equal(startRes.ok, true);

    const v1 = runSke(["verify", dir, "--json"], dir);
    assert.equal(v1.status, 0, `verify failed: ${v1.stdout} ${v1.stderr}`);
    assert.equal(Buffer.byteLength(v1.stderr, "utf8"), 0);
    const v1Json = JSON.parse(v1.stdout);
    assert.equal(v1Json.ok, true);
    assert.equal(v1Json.schemaVersion, 1);
    assert.equal(typeof v1Json.treeFingerprint, "string");
    assert.equal(v1Json.treeFingerprint.length, 64);
    assert.equal(typeof v1Json.verifiedAt, "string");
    assert.equal(typeof v1Json.deterministicChecks, "object");
    assert.equal(v1Json.deterministicChecks.secretScan.ok, true);
    assert.ok(Array.isArray(v1Json.notVerifiedBySke));
    assert.ok(v1Json.notVerifiedBySke.length >= 2);

    // Modify tracked file after verify -> evidence becomes stale.
    writeFileSync(join(dir, "app.js"), "export const ok = 'changed';\n", "utf8");

    const doneStale = runSke(["handoff", "done", "TASK-1", "--summary", "should fail stale", "--root", dir, "--json"], dir);
    assert.equal(doneStale.status, 1);
    assert.equal(Buffer.byteLength(doneStale.stderr, "utf8"), 0);
    const doneStaleJson = JSON.parse(doneStale.stdout);
    assert.equal(doneStaleJson.ok, false);
    assert.equal(doneStaleJson.schemaVersion, 1);
    assert.equal(doneStaleJson.errorCode, "STALE_VERIFY_EVIDENCE");
    assert.equal(doneStaleJson.errorDetail.code, "STALE_VERIFY_EVIDENCE");

    // Re-verify -> fresh evidence -> handoff done succeeds.
    const v2 = runSke(["verify", dir, "--json"], dir);
    assert.equal(v2.status, 0);
    const v2Json = JSON.parse(v2.stdout);
    assert.notEqual(v2Json.treeFingerprint, v1Json.treeFingerprint);

    const doneFresh = runSke(["handoff", "done", "TASK-1", "--summary", "verified fresh", "--root", dir, "--json"], dir);
    assert.equal(doneFresh.status, 0, doneFresh.stdout);
    assert.equal(Buffer.byteLength(doneFresh.stderr, "utf8"), 0);
    const doneFreshJson = JSON.parse(doneFresh.stdout);
    assert.equal(doneFreshJson.ok, true);
    assert.equal(doneFreshJson.evidenceStale, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("2. Concurrency lock, stale-lock recovery, idempotency, and corrupt JSON safety", async () => {
  const dir = makeTempGitRepo("ske-v051-lock-");
  try {
    initProject(dir, { tier: "standard", mode: "local" });

    // Parallel handoff mutations must not corrupt STATE.md or leave .handoff/.lock behind.
    const [r1, r2] = await Promise.all([
      runSkeAsync(["handoff", "start", "TASK-A", "--title", "Parallel A", "--root", dir, "--json"], dir),
      runSkeAsync(["handoff", "start", "TASK-B", "--title", "Parallel B", "--root", dir, "--json"], dir),
    ]);
    assert.equal(r1.status, 0, r1.stdout + r1.stderr);
    assert.equal(r2.status, 0, r2.stdout + r2.stderr);
    assert.equal(existsSync(join(dir, HANDOFF_LOCK_REL)), false, ".handoff/.lock must be cleaned up");
    const taskA = JSON.parse(readFileSync(join(dir, ".handoff", "tasks", "TASK-A.json"), "utf8"));
    const taskB = JSON.parse(readFileSync(join(dir, ".handoff", "tasks", "TASK-B.json"), "utf8"));
    assert.equal(taskA.status, "IN_PROGRESS");
    assert.equal(taskB.status, "IN_PROGRESS");

    // Stale lock with dead PID must be reclaimed cleanly.
    const lockFull = join(dir, HANDOFF_LOCK_REL);
    writeFileSync(lockFull, JSON.stringify({ pid: 999999, acquiredAt: "2020-01-01T00:00:00.000Z" }), "utf8");
    const synced = syncHandoffState(dir);
    assert.equal(synced.ok, true);
    assert.equal(existsSync(lockFull), false, "stale lock must be removed after recovery");

    // Idempotency: start TASK-1 twice -> TASK_ALREADY_ACTIVE.
    const s1 = startHandoffTask(dir, { id: "TASK-1", title: "First start" });
    assert.equal(s1.ok, true);
    const s2 = startHandoffTask(dir, { id: "TASK-1", title: "Duplicate start" });
    assert.equal(s2.ok, false);
    assert.equal(s2.errorCode, "TASK_ALREADY_ACTIVE");

    // Idempotency: done TASK-1 twice -> TASK_ALREADY_DONE with no duplicate LOG.md line.
    const d1 = doneHandoffTask(dir, { id: "TASK-1", summary: "Closed once" });
    assert.equal(d1.ok, true);
    const logAfterFirst = readFileSync(join(dir, HANDOFF_LOG_REL), "utf8");
    const count1 = (logAfterFirst.match(/\| TASK-1 \|/g) || []).length;
    assert.equal(count1, 1);

    const d2 = doneHandoffTask(dir, { id: "TASK-1", summary: "Closed twice" });
    assert.equal(d2.ok, false);
    assert.equal(d2.errorCode, "TASK_ALREADY_DONE");
    const logAfterSecond = readFileSync(join(dir, HANDOFF_LOG_REL), "utf8");
    const count2 = (logAfterSecond.match(/\| TASK-1 \|/g) || []).length;
    assert.equal(count2, 1, "LOG.md must not contain duplicate TASK-1 entries");

    // Missing task -> TASK_NOT_FOUND.
    const missing = doneHandoffTask(dir, { id: "TASK-MISSING", summary: "Nope" });
    assert.equal(missing.ok, false);
    assert.equal(missing.errorCode, "TASK_NOT_FOUND");

    // Corrupt task JSON -> CORRUPT_TASK_FILE without touching LOG.md or PLAN.md.
    mkdirSync(join(dir, ".handoff", "tasks"), { recursive: true });
    writeFileSync(join(dir, ".handoff", "tasks", "TASK-BAD.json"), "{ not-valid-json", "utf8");
    const planBefore = readFileSync(join(dir, ".handoff", "PLAN.md"), "utf8");
    const badRes = doneHandoffTask(dir, { id: "TASK-BAD", summary: "Should fail" });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.errorCode, "CORRUPT_TASK_FILE");
    assert.equal(readFileSync(join(dir, ".handoff", "PLAN.md"), "utf8"), planBefore);
    assert.equal(readFileSync(join(dir, HANDOFF_LOG_REL), "utf8"), logAfterSecond);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("3. Config security: traversal rejection, case-insensitive Tier D, and unknown fields", () => {
  const dir = makeTempGitRepo("ske-v051-cfg-");
  try {
    const trav = validateCustomRiskPaths(dir, { tierD: ["../../etc/passwd"] });
    assert.equal(trav.ok, false);
    assert.match(trav.errors[0], /\.\./);

    const abs = validateCustomRiskPaths(dir, { tierC: ["/etc/shadow"] });
    assert.equal(abs.ok, false);
    assert.match(abs.errors[0], /relative/i);

    const dedup = validateCustomRiskPaths(dir, {
      tierC: ["config\\secrets.json", "config/secrets.json", "infra/**", "infra/prod.yaml"],
    });
    assert.equal(dedup.ok, true);
    assert.deepEqual(dedup.normalized.tierC, ["config/secrets.json", "infra/**"]);
    assert.ok(dedup.warnings.length >= 2);

    // Case-insensitive Tier D matching catches .ENV, Key.PEM, ID_RSA.
    assert.equal(isSensitiveTierDPath(".ENV"), true);
    assert.equal(isSensitiveTierDPath("certs/Key.PEM"), true);
    assert.equal(isSensitiveTierDPath("ssh/ID_RSA_PROD"), true);
    assert.equal(isSensitiveTierDPath(".env.example"), false);

    // Unknown top-level config field detection.
    const unknown = detectUnknownConfigFields({ version: 1, tier: "standard", typoField: true, extraUnknown: 123 });
    assert.deepEqual(unknown, ["extraUnknown", "typoField"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("4. Strict --json error envelope on unknown command and missing task ID", () => {
  const cases = [
    ["unknown-cmd-xyz", "--json"],
    ["handoff", "done", "--json"],
    ["check", "--mode", "invalid-mode", "--json"],
  ];

  for (const args of cases) {
    const res = runSke(args);
    assert.notEqual(res.status, 0, `expected non-zero exit for: ske ${args.join(" ")}`);
    assert.equal(
      Buffer.byteLength(res.stderr, "utf8"),
      0,
      `expected stderrBytes === 0 for: ske ${args.join(" ")}, got: ${res.stderr}`,
    );
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, false);
    assert.equal(json.schemaVersion, 1);
    assert.equal(typeof json.errorCode, "string");
    assert.equal(typeof json.error, "string");
    assert.equal(typeof json.errorDetail?.code, "string");
    assert.equal(typeof json.errorDetail?.message, "string");
  }
});

test("5. MCP error semantics: ske_handoff_done returns isError: true and structured error", () => {
  const dir = makeTempGitRepo("ske-v051-mcp-");
  try {
    initProject(dir, { tier: "strict", mode: "local" });

    // Missing task.
    const missingResp = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "ske_handoff_done",
          arguments: { id: "TASK-NOPE", summary: "missing task" },
        },
      },
      dir,
    );
    assert.equal(missingResp.result.isError, true);
    assert.equal(missingResp.result.structuredContent.ok, false);
    assert.equal(missingResp.result.structuredContent.schemaVersion, 1);
    assert.equal(missingResp.result.structuredContent.errorCode, "TASK_NOT_FOUND");
    assert.equal(missingResp.result.structuredContent.errorDetail.code, "TASK_NOT_FOUND");

    // Unverified task in strict tier.
    startHandoffTask(dir, { id: "TASK-STRICT", title: "Strict task" });
    const unverifiedResp = handleJsonRpcMessage(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "ske_handoff_done",
          arguments: { id: "TASK-STRICT", summary: "no verify yet" },
        },
      },
      dir,
    );
    assert.equal(unverifiedResp.result.isError, true);
    assert.equal(unverifiedResp.result.structuredContent.ok, false);
    assert.equal(unverifiedResp.result.structuredContent.schemaVersion, 1);
    assert.equal(unverifiedResp.result.structuredContent.errorCode, "VERIFICATION_REQUIRED");
    assert.equal(unverifiedResp.result.structuredContent.errorDetail.code, "VERIFICATION_REQUIRED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("6. Brownfield ske init summary reports detectedCommands, unsetCommands, createdFiles, and preservedFiles", () => {
  const dir = makeTempGitRepo("ske-v051-init-");
  try {
    writeFileSync(join(dir, "AGENTS.md"), "# Custom Team Agents\n", "utf8");
    const initCli = runSke(["init", dir, "--mode", "local", "--tier", "standard", "--json"]);
    assert.equal(initCli.status, 0, initCli.stdout + initCli.stderr);
    assert.equal(Buffer.byteLength(initCli.stderr, "utf8"), 0);
    const json = JSON.parse(initCli.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.schemaVersion, 1);
    assert.equal(json.detectedCommands.test, "npm test");
    assert.ok(json.unsetCommands.includes("lint"));
    assert.ok(json.unsetCommands.includes("typecheck"));
    assert.ok(json.createdFiles.includes("ske.config.json"));
    assert.ok(json.preservedFiles.includes("AGENTS.md"));
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf8"), "# Custom Team Agents\n");

    const human = formatInitReport(json);
    assert.match(human, /Detected automatically:/);
    assert.match(human, /Not detected \(unset\):/);
    assert.match(human, /Files created:/);
    assert.match(human, /Files preserved \(custom existing\):/);
    assert.match(human, /Next step: ske next/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
