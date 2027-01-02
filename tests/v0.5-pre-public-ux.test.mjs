// Regression tests for Pre-Public UX & Polish (fail-fast unknown flags,
// README/help parity, brownfield fast-path, actionable guard/verify/stale output,
// and manifest ownership / DISCOVERY.md cleanliness).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  });
}

function initGitRepo(dir) {
  assert.equal(spawnSync("git", ["init"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.name", "Test User"], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "commit.gpgsign", "false"], { cwd: dir, encoding: "utf8" }).status, 0);
  writeFileSync(
    join(dir, "package.json"),
    `${JSON.stringify({
      name: "mini-ux-app",
      version: "1.0.0",
      scripts: { test: "node -e \"console.log('ok')\"" },
    }, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(join(dir, "index.js"), "export const ok = true;\n", "utf8");
  assert.equal(spawnSync("git", ["add", "."], { cwd: dir, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["commit", "-m", "chore: initial"], { cwd: dir, encoding: "utf8" }).status, 0);
}

function withTempRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), "ske-pre-public-ux-"));
  try {
    initGitRepo(dir);
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("1. fail-fast unknown flags return non-zero and valid UNKNOWN_FLAG JSON with zero stderr", () => {
  const textRes = runSke(["verify", "--strict"]);
  assert.equal(textRes.status, 2);
  assert.match(textRes.stderr, /--strict/);
  assert.match(textRes.stderr, /ske verify --help/);

  const jsonCases = [
    ["verify", "--strict", "--json"],
    ["next", "--unknown-flag", "--json"],
    ["init", "--unknown-flag", "--json"],
    ["handoff", "start", "TASK-1", "--unknown-flag", "--json"],
  ];
  for (const args of jsonCases) {
    const res = runSke(args);
    assert.equal(res.status, 2, `expected exit 2 for: ske ${args.join(" ")}`);
    assert.equal(Buffer.byteLength(res.stderr, "utf8"), 0, `expected stderrBytes=0 for: ske ${args.join(" ")}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.error?.code, "UNKNOWN_FLAG");
    assert.equal(typeof parsed.error?.message, "string");
  }
});

test("2. CLI help and README.md have zero legacy preset drift or broken relative repo links", () => {
  for (const args of [["--help"], ["init", "--help"]]) {
    const res = runSke(args);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.doesNotMatch(res.stdout, /--profile|--preset|hackathon|robotics/);
  }

  const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
  const idReadme = readFileSync(join(REPO_ROOT, "docs", "i18n", "id", "README.md"), "utf8");
  for (const [label, content] of [["README.md", readme], ["docs/i18n/id/README.md", idReadme]]) {
    assert.doesNotMatch(content, /\]\((\.\/|\.\.\/)*(docs\/|SECURITY\.md|CONTRIBUTING\.md|CHANGELOG\.md)/, `${label} has relative link to non-tarball path`);
    assert.doesNotMatch(content, /src="(\.\/|\.\.\/)*docs\//, `${label} has relative docs image src`);
    assert.doesNotMatch(content, /\b0\.5\.[01]\b/, `${label} contains stale version 0.5.0/0.5.1`);
  }
});

test("3. brownfield fast-path on standard tier recommends handoff start without blocking on docs/discovery", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    const nextRes = runSke(["next", dir, "--json"], dir);
    assert.equal(nextRes.status, 0, nextRes.stderr || nextRes.stdout);
    const data = JSON.parse(nextRes.stdout);
    assert.equal(data.phase, "READY_TO_BUILD");
    assert.match(data.recommendedAction, /ske handoff start/);
    assert.equal(data.blockers.some((b) => /DISCOVERY|PRD\.md|ARCHITECTURE\.md/.test(b)), false);
  });
});

test("4. actionable guard output, dirty tree warning on handoff start, and command names in verify", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    // Dirty working tree before task start
    writeFileSync(join(dir, "unrelated.txt"), "setup change\n", "utf8");
    const startRes = runSke(["handoff", "start", "TASK-UX-1", "--title", "Test UX", "--allowed", "index.js", "--root", dir], dir);
    assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);
    assert.match(startRes.stdout, /WARNING:.*unrelated\.txt/);

    // verify fails on unrelated.txt outside allowedPaths and prints allowedPaths + FIX hint
    const failVerify = runSke(["verify", dir], dir);
    assert.equal(failVerify.status, 1);
    assert.match(failVerify.stdout, /allowedPaths: index\.js/);
    assert.match(failVerify.stdout, /FIX:/);
    assert.match(failVerify.stdout, /commands: PASS \(npm test\)/);
  });
});

test("5. stale evidence blocks standard tier and displays STALE consistently with --allow-unverified", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(runSke(["handoff", "start", "TASK-STALE-1", "--title", "Stale test", "--allowed", "index.js", "--root", dir], dir).status, 0);
    assert.equal(runSke(["verify", dir], dir).status, 0);
    writeFileSync(join(dir, "index.js"), "export const ok = false;\n", "utf8");

    const blockedRes = runSke(["handoff", "done", "TASK-STALE-1", "--summary", "Edited after verify", "--root", dir], dir);
    assert.notEqual(blockedRes.status, 0);
    assert.match(blockedRes.stderr, /Files changed after the last 'ske verify'/);

    const doneRes = runSke(["handoff", "done", "TASK-STALE-1", "--summary", "Edited after verify", "--allow-unverified", "--root", dir], dir);
    assert.equal(doneRes.status, 0, doneRes.stderr || doneRes.stdout);
    assert.match(doneRes.stdout, /verify=STALE/);
    assert.doesNotMatch(doneRes.stdout, /verify=PASS/);

    const logContent = readFileSync(join(dir, ".handoff", "LOG.md"), "utf8");
    assert.match(logContent, /verify=STALE/);
    assert.doesNotMatch(logContent, /verify=PASS/);

    const statusRes = runSke(["handoff", "status", dir], dir);
    assert.equal(statusRes.status, 0, statusRes.stderr || statusRes.stdout);
    assert.match(statusRes.stdout, /\[STALE\]/);
    assert.doesNotMatch(statusRes.stdout, /\[PASS\]/);
  });
});

test("6. managed-manifest ownership and DISCOVERY.md cleanliness", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    const manifest = JSON.parse(readFileSync(join(dir, ".ske", "state", "managed-manifest.json"), "utf8"));
    assert.equal(manifest.files[".handoff/STATE.md"]?.ownership, "ske-managed");
    assert.equal(manifest.files[".handoff/PLAN.md"]?.ownership, "operator-owned");
    assert.equal(manifest.files[".handoff/LOG.md"]?.ownership, "operator-owned");

    const discovery = readFileSync(join(dir, ".handoff", "DISCOVERY.md"), "utf8");
    assert.doesNotMatch(discovery, /Copy this template to `\.handoff\/DISCOVERY\.md`/);
  });
});
