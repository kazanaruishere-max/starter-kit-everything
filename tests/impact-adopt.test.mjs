import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { analyzeImpact } from "../scripts/intel/impact.mjs";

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

function snapshotTree(root, dir = root, out = new Map()) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".ske") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      snapshotTree(root, full, out);
    } else if (entry.isFile()) {
      const rel = relative(root, full).split(sep).join("/");
      out.set(rel, readFileSync(full, "utf8"));
    }
  }
  return out;
}

function makeChainRepo() {
  const root = mkdtempSync(join(tmpdir(), "ske-impact-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
  writeRel(root, "package.json", JSON.stringify({
    name: "chain-app",
    version: "1.0.0",
    type: "module",
    scripts: { test: "node --test" },
  }, null, 2));
  writeRel(root, "src/a.mjs", "export function add(x, y) { return x + y; }\n");
  writeRel(root, "src/b.mjs", 'import { add } from "./a.mjs";\nexport function doubleSum(x, y) { return add(x, y) * 2; }\n');
  writeRel(root, "tests/b.test.mjs", 'import assert from "node:assert/strict";\nimport { doubleSum } from "../src/b.mjs";\nassert.equal(doubleSum(1, 2), 6);\n');
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial chain"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  return { root, baseCommit };
}

test("analyzeImpact detects 1-hop and 2-hop reverse dependencies and affected test files", () => {
  const { root, baseCommit } = makeChainRepo();
  try {
    // Modify a.mjs (uncommitted working tree change against baseCommit)
    writeRel(root, "src/a.mjs", "export function add(x, y) { return x + y + 0; }\n");

    const impact = analyzeImpact(root, { baseCommit });
    assert.equal(impact.ok, true);
    assert.equal(impact.scanned, true);
    assert.deepEqual(impact.directChangedFiles, ["src/a.mjs"]);
    assert.deepEqual(impact.directDependents, ["src/b.mjs"]);
    assert.deepEqual(impact.transitiveDependents, ["tests/b.test.mjs"]);
    assert.deepEqual(impact.reverseDependencies, ["src/b.mjs", "tests/b.test.mjs"]);
    assert.deepEqual(impact.affectedTestFiles, ["tests/b.test.mjs"]);
    assert.equal(impact.riskSummary.level, "medium");

    // CLI impact --files mode works identically
    const cli = spawnSync(process.execPath, [SKE_CLI, "impact", "--files", "src/a.mjs", "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.directDependents, ["src/b.mjs"]);
    assert.deepEqual(parsed.affectedTestFiles, ["tests/b.test.mjs"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ske adopt is read-only outside .ske/ and reports brownfield readiness", () => {
  const { root } = makeChainRepo();
  try {
    const before = snapshotTree(root);

    const cli = spawnSync(process.execPath, [SKE_CLI, "adopt", root, "--json"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    const report = JSON.parse(cli.stdout);

    assert.equal(report.ok, true);
    assert.equal(report.readOnly, true);
    assert.equal(report.cacheWritten, ".ske/");
    assert.equal(report.readiness.status, "NEEDS_SETUP");
    assert.equal(report.readiness.passed, 0);
    assert.equal(report.readiness.total, 4);
    assert.equal(report.checks.agentsMd, false);
    assert.equal(report.checks.claudeMd, false);
    assert.equal(report.checks.verifyMd, false);
    assert.equal(report.checks.ciWorkflow, false);
    assert.ok(report.summary.manifests.some((m) => m.path === "package.json"));
    assert.ok(report.summary.testRunners.some((r) => r.command === "npm run test"));
    assert.ok(report.recommendations.length >= 4);

    // Local cache .ske/ was written
    assert.equal(existsSync(join(root, ".ske", "memory", "project-facts.jsonl")), true);

    // No file outside .ske/ was created, deleted, or modified
    const after = snapshotTree(root);
    assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
    for (const [rel, content] of before.entries()) {
      assert.equal(after.get(rel), content, `unexpected modification outside .ske/: ${rel}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
