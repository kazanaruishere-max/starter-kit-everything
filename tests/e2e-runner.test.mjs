import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempRepo() {
  const root = mkdtempSync(join(tmpdir(), "ske-e2e-test-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE E2E Test"]);
  git(root, ["config", "user.email", "ske-e2e@example.com"]);
  writeRel(root, "package.json", JSON.stringify({ name: "e2e-fixture", version: "1.0.0", type: "module" }, null, 2));
  writeRel(root, "src/index.mjs", "export const ok = true;\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial commit"]);
  return root;
}

function worktreeCount(root) {
  const out = git(root, ["worktree", "list", "--porcelain"]);
  return out.split(/\r?\n/).filter((line) => line.startsWith("worktree ")).length;
}

test("ske e2e PASS runs in isolated worktree and cleans up", () => {
  const root = makeTempRepo();
  try {
    const res = spawnSync(
      process.execPath,
      [SKE_CLI, "e2e", root, "--cmd", 'node -e "console.log(\'ok\')"', "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.status, "PASS");
    assert.equal(parsed.exitCode, 0);
    assert.equal(parsed.worktreeCleaned, true);
    assert.match(parsed.stdoutTail, /ok/);
    assert.equal(typeof parsed.durationMs, "number");
    assert.ok(parsed.commitSha);
    assert.equal(worktreeCount(root), 1, "expected no leftover temporary worktrees");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ske e2e FAIL returns exit 1 and still cleans up worktree", () => {
  const root = makeTempRepo();
  try {
    const res = spawnSync(
      process.execPath,
      [SKE_CLI, "e2e", root, "--cmd", 'node -e "process.exit(1)"', "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(res.status, 1, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.status, "FAIL");
    assert.equal(parsed.exitCode, 1);
    assert.equal(parsed.worktreeCleaned, true);
    assert.equal(worktreeCount(root), 1, "expected no leftover temporary worktrees after FAIL");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ske e2e TIMEOUT kills command, returns exit 1, and cleans up worktree", () => {
  const root = makeTempRepo();
  try {
    const res = spawnSync(
      process.execPath,
      [SKE_CLI, "e2e", root, "--cmd", 'node -e "setTimeout(()=>{}, 5000)"', "--timeout", "200", "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(res.status, 1, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.status, "TIMEOUT");
    assert.equal(parsed.exitCode, 1);
    assert.equal(parsed.worktreeCleaned, true);
    assert.equal(worktreeCount(root), 1, "expected no leftover temporary worktrees after TIMEOUT");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
