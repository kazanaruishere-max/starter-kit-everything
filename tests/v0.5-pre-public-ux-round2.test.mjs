// Regression tests for Pre-Public UX Round 2:
//   1. STALE blocking on standard tier + recovery after re-verify
//   2. STALE override (--allow-unverified) consistency across tasks/<ID>.json, STATE.md, LOG.md, and status
//   3. Safe one-step `ske uninstall` (--dry-run, --json, exclude cleanup, preserve user/custom files, unknown flag)
//   4. README EN/ID parity (no `node scripts/ske.mjs check`, Risk Tier table, uninstall, commit package.json note)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

function initGitRepo(dir, { withCustomFiles = false } = {}) {
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  };
  git("init", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test User");
  git("config", "commit.gpgsign", "false");
  writeFileSync(
    join(dir, "package.json"),
    `${JSON.stringify({
      name: "mini-round2-app",
      version: "1.0.0",
      scripts: { test: "node -e \"console.log('ok')\"" },
    }, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(join(dir, "index.js"), "export const ok = true;\n", "utf8");
  if (withCustomFiles) {
    writeFileSync(join(dir, "README.md"), "# User App\n", "utf8");
    writeFileSync(join(dir, "AGENTS.md"), "# Custom User Agents\n", "utf8");
    mkdirSync(join(dir, ".handoff"), { recursive: true });
    writeFileSync(join(dir, ".handoff", "user-note.md"), "Do not delete this user note.\n", "utf8");
  }
  git("add", ".");
  git("commit", "-m", "chore: initial");
}

function withTempRepo(fn, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ske-round2-"));
  try {
    initGitRepo(dir, opts);
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("1. STALE blocking on standard tier and clean recovery after re-verify", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(
      runSke(["handoff", "start", "TASK-R2-1", "--title", "Standard stale block", "--allowed", "index.js", "--root", dir], dir).status,
      0,
    );
    assert.equal(runSke(["verify", dir], dir).status, 0);

    // Edit allowed file after verify -> stale evidence must block handoff done on standard tier
    writeFileSync(join(dir, "index.js"), "export const ok = 'modified';\n", "utf8");

    const blocked = runSke(["handoff", "done", "TASK-R2-1", "--summary", "Should be blocked", "--root", dir, "--json"], dir);
    assert.notEqual(blocked.status, 0);
    assert.equal(Buffer.byteLength(blocked.stderr, "utf8"), 0);
    const blockedJson = JSON.parse(blocked.stdout);
    assert.equal(blockedJson.ok, false);
    assert.equal(blockedJson.schemaVersion, 1);
    assert.equal(blockedJson.errorCode, "STALE_VERIFY_EVIDENCE");
    assert.match(blockedJson.error, /Files changed after the last 'ske verify'/);

    const taskWhileBlocked = JSON.parse(readFileSync(join(dir, ".handoff", "tasks", "TASK-R2-1.json"), "utf8"));
    assert.equal(taskWhileBlocked.status, "IN_PROGRESS");

    // Re-verify -> handoff done passes cleanly
    assert.equal(runSke(["verify", dir], dir).status, 0);
    const recovered = runSke(["handoff", "done", "TASK-R2-1", "--summary", "Re-verified cleanly", "--root", dir, "--json"], dir);
    assert.equal(recovered.status, 0, recovered.stdout + recovered.stderr);
    assert.equal(Buffer.byteLength(recovered.stderr, "utf8"), 0);
    const recoveredJson = JSON.parse(recovered.stdout);
    assert.equal(recoveredJson.ok, true);
    assert.equal(recoveredJson.verificationStatus, "PASS");
    assert.equal(recoveredJson.evidenceStale, false);
    assert.equal(recoveredJson.task.verification.ok, true);
  });
});

test("2. STALE override (--allow-unverified) stays consistent across task JSON, STATE.md, LOG.md, and status", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(
      runSke(["handoff", "start", "TASK-R2-2", "--title", "Stale override", "--allowed", "index.js", "--root", dir], dir).status,
      0,
    );
    assert.equal(runSke(["verify", dir], dir).status, 0);
    writeFileSync(join(dir, "index.js"), "export const ok = 'override';\n", "utf8");

    const doneRes = runSke(
      ["handoff", "done", "TASK-R2-2", "--summary", "Closed stale intentionally", "--allow-unverified", "--root", dir, "--json"],
      dir,
    );
    assert.equal(doneRes.status, 0, doneRes.stdout + doneRes.stderr);
    assert.equal(Buffer.byteLength(doneRes.stderr, "utf8"), 0);

    const taskJson = JSON.parse(readFileSync(join(dir, ".handoff", "tasks", "TASK-R2-2.json"), "utf8"));
    assert.equal(taskJson.verification.status, "STALE");
    assert.equal(taskJson.verification.ok, false);
    assert.equal(taskJson.verification.stale, true);

    const stateMd = readFileSync(join(dir, ".handoff", "STATE.md"), "utf8");
    assert.match(stateMd, /TASK-R2-2.*\[STALE\]/);

    const logMd = readFileSync(join(dir, ".handoff", "LOG.md"), "utf8");
    assert.match(logMd, /TASK-R2-2.*verify=STALE/);

    const statusRes = runSke(["handoff", "status", dir], dir);
    assert.equal(statusRes.status, 0, statusRes.stderr || statusRes.stdout);
    assert.match(statusRes.stdout, /TASK-R2-2.*\[STALE\]/);
  });
});

test("3. ske uninstall performs clean safe rollback without touching user files", () => {
  withTempRepo((dir) => {
    const initRes = runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    assert.match(initRes.stdout, /--mode local/);
    assert.match(initRes.stdout, /npx ske uninstall/);
    assert.match(initRes.stdout, /npx ske/);

    const excludePath = join(dir, ".git", "info", "exclude");
    assert.match(readFileSync(excludePath, "utf8"), /# >>> SKE-MANAGED >>>/);
    assert.equal(existsSync(join(dir, ".ske")), true);

    // Dry-run must not delete anything
    const dryRes = runSke(["uninstall", "--root", dir, "--dry-run", "--json"], dir);
    assert.equal(dryRes.status, 0, dryRes.stdout + dryRes.stderr);
    assert.equal(Buffer.byteLength(dryRes.stderr, "utf8"), 0);
    const dryJson = JSON.parse(dryRes.stdout);
    assert.equal(dryJson.ok, true);
    assert.equal(dryJson.schemaVersion, 1);
    assert.equal(dryJson.dryRun, true);
    assert.equal(dryJson.excludeCleaned, true);
    assert.equal(existsSync(join(dir, ".ske")), true);
    assert.match(readFileSync(excludePath, "utf8"), /# >>> SKE-MANAGED >>>/);

    // Real uninstall
    const runRes = runSke(["uninstall", "--root", dir, "--json"], dir);
    assert.equal(runRes.status, 0, runRes.stdout + runRes.stderr);
    assert.equal(Buffer.byteLength(runRes.stderr, "utf8"), 0);
    const runJson = JSON.parse(runRes.stdout);
    assert.equal(runJson.ok, true);
    assert.equal(runJson.schemaVersion, 1);
    assert.equal(runJson.dryRun, false);
    assert.equal(runJson.excludeCleaned, true);
    assert.ok(runJson.removedDirs.includes(".ske/"));
    assert.ok(runJson.preservedFiles.includes("AGENTS.md"));
    assert.ok(runJson.preservedFiles.includes(".handoff/user-note.md"));

    // Verify filesystem state
    assert.doesNotMatch(readFileSync(excludePath, "utf8"), /# >>> SKE-MANAGED >>>/);
    assert.equal(existsSync(join(dir, ".ske")), false);
    assert.equal(existsSync(join(dir, ".handoff", "STATE.md")), false);
    assert.equal(existsSync(join(dir, ".handoff", "LOG.md")), false);
    assert.equal(existsSync(join(dir, ".handoff", "PLAN.md")), false);
    assert.equal(existsSync(join(dir, ".handoff", "DISCOVERY.md")), false);
    // Custom/user files must remain 100% intact
    assert.equal(readFileSync(join(dir, "README.md"), "utf8"), "# User App\n");
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf8"), "# Custom User Agents\n");
    assert.equal(readFileSync(join(dir, ".handoff", "user-note.md"), "utf8"), "Do not delete this user note.\n");

    // Unknown flag fail-fast with JSON envelope and zero stderr
    const bogus = runSke(["uninstall", "--bogus", "--json"], dir);
    assert.equal(bogus.status, 2);
    assert.equal(Buffer.byteLength(bogus.stderr, "utf8"), 0);
    const bogusJson = JSON.parse(bogus.stdout);
    assert.equal(bogusJson.ok, false);
    assert.equal(bogusJson.schemaVersion, 1);
    assert.equal(bogusJson.errorCode, "UNKNOWN_FLAG");
  }, { withCustomFiles: true });
});

test("4. README EN/ID parity: npx ske check, Risk Tier A/B/C/D table, uninstall, and commit package.json step", () => {
  const files = [
    ["README.md", readFileSync(join(REPO_ROOT, "README.md"), "utf8")],
    ["docs/i18n/id/README.md", readFileSync(join(REPO_ROOT, "docs", "i18n", "id", "README.md"), "utf8")],
  ];
  for (const [label, content] of files) {
    assert.doesNotMatch(content, /node scripts\/ske\.mjs check/, `${label} must use npx ske check`);
    assert.match(content, /npx ske check/, `${label} must mention npx ske check`);
    assert.match(content, /\|\s*`A`\s*\|/, `${label} missing Risk Tier A`);
    assert.match(content, /\|\s*`B`\s*\|/, `${label} missing Risk Tier B`);
    assert.match(content, /\|\s*`C`\s*\|/, `${label} missing Risk Tier C`);
    assert.match(content, /\|\s*`D`\s*\|/, `${label} missing Risk Tier D`);
    assert.match(content, /npx ske uninstall --dry-run/, `${label} missing uninstall dry-run`);
    assert.match(content, /npx ske uninstall\b/, `${label} missing uninstall`);
    assert.match(content, /npm uninstall ske-tooling/, `${label} missing npm uninstall ske-tooling`);
    assert.match(content, /git add package\.json package-lock\.json/, `${label} missing Quick Start commit package.json step`);
  }
});
