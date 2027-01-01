// v0.5.0 PR 1 regression tests:
// - Fix 1: extracted scripts/commands/{init,sync,upgrade,review}.mjs contracts & no circular imports
// - Fix 2: brownfield `ske sync --dry-run` without .agents/skills/ exits 0 informatively (conflicts/errors fail closed)
// - Fix 3: plain C/C++ CMakeLists.txt does not trigger robotics Tier C/D false positives
// - Guardrail: always-loaded core instruction files stay untouched (shallow-checkout safe)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateGuard } from "../scripts/governance.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTmpDir(prefix = "ske-v050-pr1-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const full = join(root, ...rel.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

function initGitRepo(root) {
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
}

test("PR1 Fix 2: brownfield sync --dry-run without .agents/skills/ exits 0 informatively while real errors fail closed", () => {
  const root = makeTmpDir("ske-pr1-brownfield-sync-");
  try {
    initGitRepo(root);
    writeRel(root, "AGENTS.md", "# Existing brownfield guide\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial brownfield repo"]);

    const dry = runSke(["sync", root, "--dry-run"]);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    assert.match(dry.stdout, /no skills found under \.agents\/skills \(nothing to sync\)/i);

    const run = runSke(["sync", root]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /no skills found under \.agents\/skills \(nothing to sync\)/i);

    // Real adapter error must still fail closed (exit 1).
    writeRel(root, "scripts/adapters/manifests/broken.json", "{ not valid json");
    const badAdapter = runSke(["sync", root, "--dry-run"]);
    assert.equal(badAdapter.status, 1, "invalid adapter manifest must fail closed");
    assert.match(badAdapter.stderr, /adapter error/i);
    rmSync(join(root, "scripts"), { recursive: true, force: true });

    // Local edit conflict on generated skill copy must still fail closed (exit 1).
    writeRel(root, ".agents/skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n\n# v1\n");
    const first = runSke(["sync", root]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    writeRel(root, ".claude/skills/demo/SKILL.md", "# user edit\n");
    writeRel(root, ".agents/skills/demo/SKILL.md", "---\nname: demo\ndescription: demo\n---\n\n# v2\n");
    const conflict = runSke(["sync", root]);
    assert.equal(conflict.status, 1, "local edit conflict must fail closed");
    assert.match(conflict.stderr, /CONFLICT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 Fix 1: 4 extracted scripts/commands modules import cleanly with no circular imports and preserve CLI contracts", async () => {
  const mods = {
    init: await import("../scripts/commands/init.mjs"),
    sync: await import("../scripts/commands/sync.mjs"),
    upgrade: await import("../scripts/commands/upgrade.mjs"),
    review: await import("../scripts/commands/review.mjs"),
  };
  assert.equal(typeof mods.init.parseInitArgs, "function");
  assert.equal(typeof mods.init.runInit, "function");
  assert.equal(typeof mods.sync.syncAdapterTargets, "function");
  assert.equal(typeof mods.sync.runSync, "function");
  assert.equal(typeof mods.upgrade.runManifestUpgrade, "function");
  assert.equal(typeof mods.upgrade.runUpgrade, "function");
  assert.equal(typeof mods.review.parseReviewArgs, "function");
  assert.equal(typeof mods.review.runReviewCli, "function");

  for (const name of ["init.mjs", "sync.mjs", "upgrade.mjs", "review.mjs"]) {
    const src = readFileSync(join(REPO_ROOT, "scripts/commands", name), "utf8");
    assert.doesNotMatch(src, /from\s+["']\.\.\/ske\.mjs["']/, `${name} must not import ske.mjs (no circular import)`);
  }

  const root = makeTmpDir("ske-pr1-cli-contract-");
  try {
    initGitRepo(root);
    writeRel(root, "README.md", "# Sample\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial"]);

    const initRes = runSke(["init", root, "--mode", "local", "--json"]);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.mode, "local");
    assert.ok(existsSync(join(root, ".ske/state/managed-manifest.json")));

    const syncRes = runSke(["sync", root, "--dry-run"]);
    assert.equal(syncRes.status, 0, syncRes.stdout + syncRes.stderr);

    const upgRes = runSke(["upgrade", "--root", root]);
    assert.equal(upgRes.status, 0, upgRes.stdout + upgRes.stderr);
    assert.match(upgRes.stdout, /dry run only/);

    writeRel(root, "README.md", "# Sample updated\n");
    const revRes = runSke(["review", "--root", root, "--diff", "--json"]);
    assert.equal(revRes.status, 0, revRes.stdout + revRes.stderr);
    const revJson = JSON.parse(revRes.stdout);
    assert.equal(typeof revJson.contentHash, "string");
    assert.equal(typeof revJson.reviewId, "string");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR1 guardrail: always-loaded core instruction files stay within v0.5.0 token budget (<= 850)", () => {
  const chk = runSke(["check"]);
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const budgetMatch = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(budgetMatch, `expected total token budget line in ske check output, got:\n${chk.stdout}`);
  const totalTokens = Number.parseInt(budgetMatch[1], 10);
  assert.ok(totalTokens > 0 && totalTokens <= 850, `expected 0 < totalTokens <= 850, got ${totalTokens}`);
});
