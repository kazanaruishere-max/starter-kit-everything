import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { evaluateGuard } from "../scripts/governance.mjs";

const SKE_BIN = resolve("scripts/ske.mjs");

function runGit(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  return res.stdout;
}

function runSke(cwd, args) {
  const res = spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  let json = null;
  if (args.includes("--json")) {
    json = JSON.parse(res.stdout);
  }
  return {
    status: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    stderrBytes: Buffer.byteLength(res.stderr || "", "utf8"),
    json,
  };
}

function initTempGitRepo(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  runGit(dir, ["init", "-b", "feat/qa-sweep"]);
  runGit(dir, ["config", "user.email", "qa@example.com"]);
  runGit(dir, ["config", "user.name", "SKE QA"]);
  return dir;
}

function writeJson(filePath, obj) {
  writeFileSync(filePath, `${JSON.stringify(obj, null, 2)}\n`, "utf8");
}

function writeBaselineConfig(dir, { tier = "standard", verifyCmd = 'node -e "process.exit(0)"' } = {}) {
  writeJson(join(dir, "ske.config.json"), {
    version: 1,
    tier,
    mode: "local",
    steered: true,
    commands: { verify: verifyCmd },
  });
}

test("QA sweep: gitignored local .env does not trigger false positive in guard or verify", () => {
  const dir = initTempGitRepo("ske-qa-env-ignored-");
  const packetDir = mkdtempSync(join(tmpdir(), "ske-qa-packet-"));
  try {
    writeFileSync(join(dir, ".gitignore"), ".env\n.ske/\n.handoff/\n", "utf8");
    writeFileSync(join(dir, "README.md"), "# QA fixture\n", "utf8");
    writeBaselineConfig(dir);
    runGit(dir, ["add", ".gitignore", "README.md", "ske.config.json"]);
    runGit(dir, ["commit", "-m", "chore: baseline"]);
    const baseCommit = runGit(dir, ["rev-parse", "HEAD"]).trim();

    // Synthetic gitignored local .env (not tracked, not staged)
    writeFileSync(join(dir, ".env"), "LOCAL_QA_MODE=1\n", "utf8");
    assert.equal(runGit(dir, ["status", "--short"]).trim(), "");

    const packetPath = join(packetDir, "packet.json");
    writeJson(packetPath, {
      id: "QA-ENV-01",
      objective: "Verify gitignored local .env is ignored by guard",
      baseCommit,
      status: "in_progress",
      dependencies: [],
      allowedPaths: ["README.md", "AGENTS.local.md"],
      forbiddenPaths: [".env"],
      riskTier: "B",
      acceptanceCriteria: ["guard passes with gitignored .env present"],
      verificationCommands: ["node -e \"process.exit(0)\""],
    });

    const guardRes = evaluateGuard(dir, { packetPath });
    assert.equal(guardRes.ok, true, JSON.stringify(guardRes));
    assert.equal(guardRes.status, "PASS");
    assert.ok(!guardRes.changedFiles.includes(".env"), "gitignored .env must not appear in guard.changedFiles");

    const verifyRes = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.equal(verifyRes.status, 0, verifyRes.stdout || verifyRes.stderr);
    assert.equal(verifyRes.stderrBytes, 0);
    assert.equal(verifyRes.json.schemaVersion, 1);
    assert.equal(verifyRes.json.guard.ok, true);
    assert.ok(!verifyRes.json.guard.changedFiles.includes(".env"), "gitignored .env must not appear in verify.guard.changedFiles");
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("QA sweep: untracked non-ignored .env/leak.pem and force-staged gitignored .env stay BLOCKED as Tier D", () => {
  const dir = initTempGitRepo("ske-qa-env-negative-");
  const packetDir = mkdtempSync(join(tmpdir(), "ske-qa-packet-neg-"));
  try {
    writeFileSync(join(dir, ".gitignore"), ".env\n.ske/\n.handoff/\n", "utf8");
    writeFileSync(join(dir, "README.md"), "# QA negative fixture\n", "utf8");
    writeBaselineConfig(dir);
    runGit(dir, ["add", ".gitignore", "README.md", "ske.config.json"]);
    runGit(dir, ["commit", "-m", "chore: baseline"]);
    const baseCommit = runGit(dir, ["rev-parse", "HEAD"]).trim();

    const packetPath = join(packetDir, "packet.json");
    writeJson(packetPath, {
      id: "QA-ENV-02",
      objective: "Ensure sensitive paths stay hard-blocked when staged or untracked non-ignored",
      baseCommit,
      status: "in_progress",
      dependencies: [],
      allowedPaths: ["**"],
      forbiddenPaths: [],
      riskTier: "B",
      acceptanceCriteria: ["Tier D sensitive paths stay blocked"],
      verificationCommands: ["node -e \"process.exit(0)\""],
    });

    // 1. Untracked non-ignored leak.pem -> BLOCKED as Tier D in both guard and verify
    writeFileSync(join(dir, "leak.pem"), "dummy qa pem content\n", "utf8");
    const guardPem = evaluateGuard(dir, { packetPath, approveTierC: true });
    assert.equal(guardPem.ok, false);
    assert.equal(guardPem.effectiveRiskTier, "D");
    assert.ok(guardPem.violations.some((v) => v.file === "leak.pem" && v.reason === "default_sensitive_path"));

    const verifyPem = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.notEqual(verifyPem.status, 0);
    assert.equal(verifyPem.stderrBytes, 0);
    assert.equal(verifyPem.json.guard.ok, false);
    assert.ok(verifyPem.json.guard.violations.some((v) => v.file === "leak.pem" && v.reason === "default_sensitive_path"));
    unlinkSync(join(dir, "leak.pem"));

    // 2. Untracked non-ignored .env.extra -> BLOCKED as Tier D
    writeFileSync(join(dir, ".env.extra"), "LOCAL_QA_MODE=1\n", "utf8");
    const guardEnvExtra = evaluateGuard(dir, { packetPath, approveTierC: true });
    assert.equal(guardEnvExtra.ok, false);
    assert.equal(guardEnvExtra.effectiveRiskTier, "D");
    assert.ok(guardEnvExtra.violations.some((v) => v.file === ".env.extra" && v.reason === "default_sensitive_path"));
    unlinkSync(join(dir, ".env.extra"));

    // 3. Force-staged gitignored .env (`git add -f .env`) -> BLOCKED as Tier D
    writeFileSync(join(dir, ".env"), "LOCAL_QA_MODE=1\n", "utf8");
    runGit(dir, ["add", "-f", ".env"]);
    const guardStaged = evaluateGuard(dir, { packetPath, approveTierC: true });
    assert.equal(guardStaged.ok, false);
    assert.equal(guardStaged.effectiveRiskTier, "D");
    assert.ok(guardStaged.violations.some((v) => v.file === ".env" && v.reason === "default_sensitive_path"));

    const verifyStaged = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.notEqual(verifyStaged.status, 0);
    assert.equal(verifyStaged.stderrBytes, 0);
    assert.equal(verifyStaged.json.guard.ok, false);
    assert.ok(verifyStaged.json.guard.violations.some((v) => v.file === ".env" && v.reason === "default_sensitive_path"));
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("QA sweep: scope guard, stale verify evidence, idempotent done, and strict --json error envelope", () => {
  const dir = initTempGitRepo("ske-qa-lifecycle-");
  try {
    writeFileSync(join(dir, ".gitignore"), ".env\n.ske/\n", "utf8");
    writeFileSync(join(dir, "README.md"), "# QA lifecycle\n", "utf8");
    writeBaselineConfig(dir, { tier: "standard" });
    mkdirSync(join(dir, ".handoff"), { recursive: true });
    writeFileSync(join(dir, ".handoff", "STATE.md"), "active_task: null\n", "utf8");
    runGit(dir, ["add", ".gitignore", "README.md", "ske.config.json", ".handoff/STATE.md"]);
    runGit(dir, ["commit", "-m", "chore: baseline"]);
    writeFileSync(join(dir, ".env"), "LOCAL_QA_MODE=1\n", "utf8");

    const startRes = runSke(dir, ["handoff", "start", "QA-01", "--title", "QA allowed edit", "--allowed", "qa-allowed.txt", "--json"]);
    assert.equal(startRes.status, 0, startRes.stdout || startRes.stderr);

    // Out-of-scope file blocked
    writeFileSync(join(dir, "qa-allowed.txt"), "line 1\n", "utf8");
    writeFileSync(join(dir, "OUT_OF_SCOPE.txt"), "nope\n", "utf8");
    const verifyOos = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.notEqual(verifyOos.status, 0);
    assert.equal(verifyOos.json.guard.ok, false);
    unlinkSync(join(dir, "OUT_OF_SCOPE.txt"));

    // Clean verify passes even with gitignored .env present
    const verifyOk = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.equal(verifyOk.status, 0, verifyOk.stdout);
    assert.equal(verifyOk.json.guard.ok, true);

    // Modify allowed file after verify -> stale evidence
    writeFileSync(join(dir, "qa-allowed.txt"), "line 1\nline 2 stale\n", "utf8");

    writeBaselineConfig(dir, { tier: "strict" });
    const doneStrict = runSke(dir, ["handoff", "done", "QA-01", "--summary", "stale strict", "--json"]);
    assert.notEqual(doneStrict.status, 0);
    assert.equal(doneStrict.json.errorCode, "STALE_VERIFY_EVIDENCE");
    assert.equal(doneStrict.stderrBytes, 0);

    writeBaselineConfig(dir, { tier: "standard" });
    const doneStdBlocked = runSke(dir, ["handoff", "done", "QA-01", "--summary", "stale standard", "--json"]);
    assert.notEqual(doneStdBlocked.status, 0);
    assert.equal(doneStdBlocked.json.errorCode, "STALE_VERIFY_EVIDENCE");
    assert.equal(doneStdBlocked.stderrBytes, 0);

    const doneStd = runSke(dir, ["handoff", "done", "QA-01", "--summary", "stale standard override", "--allow-unverified", "--json"]);
    assert.equal(doneStd.status, 0, doneStd.stdout);
    assert.equal(doneStd.json.evidenceStale, true);
    assert.equal(doneStd.json.task.verification.ok, false);
    assert.equal(doneStd.json.task.verification.status, "STALE");
    assert.equal(doneStd.stderrBytes, 0);
    assert.equal(existsSync(join(dir, ".handoff", ".lock")), false);
    assert.ok(readFileSync(join(dir, ".handoff", "LOG.md"), "utf8").includes("QA-01"));

    // Idempotency
    const doneAgain = runSke(dir, ["handoff", "done", "QA-01", "--summary", "duplicate", "--json"]);
    assert.notEqual(doneAgain.status, 0);
    assert.equal(doneAgain.json.errorCode, "TASK_ALREADY_DONE");
    assert.equal(doneAgain.stderrBytes, 0);

    // Strict --json error envelope on unknown command & missing arg
    const unk = runSke(dir, ["nonexistent-qa-command", "--json"]);
    assert.notEqual(unk.status, 0);
    assert.equal(unk.json.ok, false);
    assert.equal(unk.json.schemaVersion, 1);
    assert.equal(unk.stderrBytes, 0);

    const missing = runSke(dir, ["handoff", "start", "--json"]);
    assert.notEqual(missing.status, 0);
    assert.equal(missing.json.ok, false);
    assert.equal(missing.json.schemaVersion, 1);
    assert.equal(missing.stderrBytes, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
