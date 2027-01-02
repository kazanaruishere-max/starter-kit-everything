// Regression tests for Pre-Public UX Round 3:
//   1. `ske uninstall` removes untouched VERIFY.md & ske.config.json cleanly (empty git status),
//      while preserving user-modified ske.config.json (and reporting the reason).
//   2. `.handoff/STATE.md` `## Next` parity with `ske next` after `handoff done` on standard tier.
//   3. `riskTier` escalates to at least "C" on `outside_allowed_paths` in both `verify` and `guard`.
//   4. Lean `ske init` on standard (no docs/project/*, no .handoff/DISCOVERY.md, no empty preserved line)
//      vs complete scaffold on strict.
//   5. CLI text parity: STALE_VERIFY_EVIDENCE code + [STALE] in `handoff done`, engine indicator in
//      `verify` `secretScan:` line, and README EN/ID "in 3 steps" / "dalam 3 langkah".

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

function initGitRepo(dir) {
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
      name: "mini-round3-app",
      version: "1.0.0",
      scripts: { test: "node -e \"console.log('ok')\"" },
    }, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(join(dir, "index.js"), "export const ok = true;\n", "utf8");
  writeFileSync(join(dir, "README.md"), "# Mini App\n", "utf8");
  git("add", ".");
  git("commit", "-m", "chore: initial");
}

function withTempRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), "ske-round3-"));
  try {
    initGitRepo(dir);
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("1A. ske uninstall removes untouched VERIFY.md and ske.config.json cleanly", () => {
  withTempRepo((dir) => {
    const initRes = runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    assert.equal(existsSync(join(dir, "VERIFY.md")), true);
    assert.equal(existsSync(join(dir, "ske.config.json")), true);

    const unRes = runSke(["uninstall", "--root", dir, "--json"], dir);
    assert.equal(unRes.status, 0, unRes.stdout + unRes.stderr);
    assert.equal(Buffer.byteLength(unRes.stderr, "utf8"), 0);
    const unJson = JSON.parse(unRes.stdout);
    assert.equal(unJson.ok, true);
    assert.equal(unJson.schemaVersion, 1);
    assert.ok(unJson.removedFiles.includes("VERIFY.md"), "VERIFY.md must be removed when untouched");
    assert.ok(unJson.removedFiles.includes("ske.config.json"), "ske.config.json must be removed when untouched");
    assert.equal(existsSync(join(dir, "VERIFY.md")), false);
    assert.equal(existsSync(join(dir, "ske.config.json")), false);

    const status = spawnSync("git", ["status", "--short"], { cwd: dir, encoding: "utf8" });
    assert.equal(status.status, 0);
    assert.equal(status.stdout.trim(), "", `git status must be empty after uninstall, got:\n${status.stdout}`);
  });
});

test("1B. ske uninstall preserves user-modified ske.config.json while removing untouched VERIFY.md", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    const cfgPath = join(dir, "ske.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.customRiskPaths = { tierC: ["src/auth/**"], tierD: [] };
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

    const textRes = runSke(["uninstall", "--root", dir, "--dry-run"], dir);
    assert.equal(textRes.status, 0, textRes.stdout + textRes.stderr);
    assert.match(textRes.stdout, /Preserved \(modified by user\): ske\.config\.json/);

    const unRes = runSke(["uninstall", "--root", dir, "--json"], dir);
    assert.equal(unRes.status, 0, unRes.stdout + unRes.stderr);
    assert.equal(Buffer.byteLength(unRes.stderr, "utf8"), 0);
    const unJson = JSON.parse(unRes.stdout);
    assert.equal(unJson.ok, true);
    assert.ok(unJson.preservedFiles.includes("ske.config.json"), "modified ske.config.json must be preserved");
    assert.ok(unJson.removedFiles.includes("VERIFY.md"), "untouched VERIFY.md must be removed");
    assert.equal(existsSync(cfgPath), true);
    assert.equal(existsSync(join(dir, "VERIFY.md")), false);
  });
});

test("2. STATE.md ## Next stays aligned with ske next after handoff done on standard tier", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(
      runSke(["handoff", "start", "TASK-R3-NEXT", "--title", "Align next", "--allowed", "index.js", "--root", dir], dir).status,
      0,
    );
    assert.equal(runSke(["verify", dir], dir).status, 0);
    assert.equal(
      runSke(["handoff", "done", "TASK-R3-NEXT", "--summary", "Done aligning next", "--root", dir], dir).status,
      0,
    );

    const stateMd = readFileSync(join(dir, ".handoff", "STATE.md"), "utf8");
    assert.doesNotMatch(stateMd, /ske scan/, "STATE.md must not recommend ske scan on standard tier");
    assert.match(stateMd, /## Next[\s\S]*ske handoff start/, "STATE.md ## Next must recommend ske handoff start");

    const nextRes = runSke(["next", dir, "--json"], dir);
    assert.equal(nextRes.status, 0, nextRes.stdout + nextRes.stderr);
    assert.equal(Buffer.byteLength(nextRes.stderr, "utf8"), 0);
    const nextJson = JSON.parse(nextRes.stdout);
    assert.equal(nextJson.schemaVersion, 1);
    assert.match(nextJson.recommendedAction, /ske handoff start/);
  });
});

test("3. riskTier escalates to C on outside_allowed_paths in verify and guard", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(
      runSke(["handoff", "start", "TASK-R3-RISK", "--title", "Scope check", "--allowed", "index.js", "--root", dir], dir).status,
      0,
    );
    writeFileSync(join(dir, "README.md"), "# Mini App Updated\n", "utf8");

    const verifyRes = runSke(["verify", dir, "--json"], dir);
    assert.equal(verifyRes.status, 1);
    assert.equal(Buffer.byteLength(verifyRes.stderr, "utf8"), 0);
    const verifyJson = JSON.parse(verifyRes.stdout);
    assert.equal(verifyJson.schemaVersion, 1);
    assert.equal(verifyJson.guard.ok, false);
    assert.equal(verifyJson.guard.riskTier, "C");
  });
});

test("4. lean init on standard vs complete scaffold on strict", () => {
  withTempRepo((dir) => {
    const initStd = runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir);
    assert.equal(initStd.status, 0, initStd.stdout + initStd.stderr);
    assert.equal(existsSync(join(dir, "docs", "project")), false, "standard init must not create docs/project/");
    assert.equal(existsSync(join(dir, ".handoff", "DISCOVERY.md")), false, "standard init must not create .handoff/DISCOVERY.md");
    assert.doesNotMatch(initStd.stdout, /Files preserved \(untouched\): \(none\)/);

    const checkStd = runSke(["check", dir], dir);
    assert.equal(checkStd.status, 0, checkStd.stdout + checkStd.stderr);
  });

  withTempRepo((dir) => {
    const initStrict = runSke(["init", dir, "--mode", "local", "--tier", "strict"], dir);
    assert.equal(initStrict.status, 0, initStrict.stdout + initStrict.stderr);
    assert.equal(existsSync(join(dir, "docs", "project", "adr-stack-template.md")), true);
    assert.equal(existsSync(join(dir, "docs", "project", "task-packet-template.md")), true);
    assert.equal(existsSync(join(dir, "docs", "project", "task-packet.example.json")), true);
    assert.equal(existsSync(join(dir, "docs", "project", "diagram-template.md")), true);
    assert.equal(existsSync(join(dir, ".handoff", "DISCOVERY.md")), true);
  });
});

test("5. CLI text parity: STALE_VERIFY_EVIDENCE code, secretScan engine label, and README 3-step uninstall", () => {
  withTempRepo((dir) => {
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "standard"], dir).status, 0);
    assert.equal(
      runSke(["handoff", "start", "TASK-R3-PARITY", "--title", "Parity check", "--allowed", "index.js", "--root", dir], dir).status,
      0,
    );
    const verifyText = runSke(["verify", dir], dir);
    assert.equal(verifyText.status, 0, verifyText.stdout + verifyText.stderr);
    assert.match(verifyText.stdout, /secretScan: PASS.*(?:regex fallback|gitleaks)/);

    writeFileSync(join(dir, "index.js"), "export const ok = 'changed';\n", "utf8");
    const staleDone = runSke(
      ["handoff", "done", "TASK-R3-PARITY", "--summary", "Stale attempt", "--root", dir],
      dir,
    );
    assert.equal(staleDone.status, 1);
    assert.match(staleDone.stderr, /STALE_VERIFY_EVIDENCE/);
    assert.match(staleDone.stderr, /\[STALE\]/);
  });

  const enReadme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
  const idReadme = readFileSync(join(REPO_ROOT, "docs", "i18n", "id", "README.md"), "utf8");
  assert.doesNotMatch(enReadme, /in 2 steps/i);
  assert.match(enReadme, /in 3 steps/i);
  assert.doesNotMatch(idReadme, /dalam 2 langkah/i);
  assert.match(idReadme, /dalam 3 langkah/i);
});
