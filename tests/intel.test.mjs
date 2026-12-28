import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { createFact, sortFacts, validateFact } from "../scripts/intel/facts.mjs";
import { readSnapshot, scanProject, SKE_PATHS } from "../scripts/intel/store.mjs";
import { retrieveContext } from "../scripts/intel/context.mjs";

const FIXED_TIME = "2026-12-28T00:00:00.000Z";

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeFixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), "ske-intel-test-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);

  writeRel(root, ".gitignore", "node_modules/\ndist/\n.ske/\n");
  writeRel(root, "package.json", JSON.stringify({
    name: "fixture-app",
    version: "1.0.0",
    type: "module",
    main: "src/index.js",
    scripts: { test: "node --test" },
    dependencies: { express: "^4.19.0" },
  }, null, 2));
  writeRel(root, "src/index.js", [
    'import { greet } from "./greet.js";',
    "export function start() { return greet('world'); }",
    "",
  ].join("\n"));
  writeRel(root, "src/greet.js", [
    "export function greet(name) { return `hello ${name}`; }",
    "",
  ].join("\n"));
  writeRel(root, "tests/greet.test.js", [
    'import { greet } from "../src/greet.js";',
    "export const ok = Boolean(greet);",
    "",
  ].join("\n"));
  // Ignored noise that must never be indexed.
  writeRel(root, "node_modules/fake/index.js", "export const noise = true;\n");
  writeRel(root, "dist/bundle.js", "console.log('ignored');\n");

  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial fixture"]);
  return root;
}

test("facts contract enforces traceable provenance and deterministic sorting", () => {
  assert.throws(() => createFact({
    type: "module",
    subject: "bad",
    value: {},
    provenance: { extractedAt: FIXED_TIME, extractor: "test" },
  }), /filePath or valid git commit SHA/);

  const f1 = createFact({
    type: "module",
    subject: "b.js",
    value: { path: "b.js" },
    provenance: { filePath: "b.js", extractedAt: FIXED_TIME, extractor: "test" },
  });
  const f2 = createFact({
    type: "module",
    subject: "a.js",
    value: { path: "a.js" },
    provenance: { filePath: "a.js", extractedAt: FIXED_TIME, extractor: "test" },
  });

  assert.equal(validateFact(f1).ok, true);
  assert.deepEqual(sortFacts([f1, f2]).map((f) => f.id), ["module:a.js", "module:b.js"]);
});

test("full scan extracts verified facts, respects .gitignore, and is deterministic", () => {
  const root = makeFixtureRepo();
  try {
    const first = scanProject(root, { full: true, extractedAt: FIXED_TIME });
    assert.equal(first.stats.mode, "full");
    assert.equal(first.project.branch, "main");
    assert.match(first.project.headCommit, /^[0-9a-f]{40}$/);

    const snap = readSnapshot(root);
    assert.ok(snap, "snapshot should be readable");
    assert.equal("node_modules/fake/index.js" in snap.index.files, false);
    assert.equal("dist/bundle.js" in snap.index.files, false);
    assert.equal("src/index.js" in snap.index.files, true);

    for (const fact of snap.facts) {
      const check = validateFact(fact);
      assert.equal(check.ok, true, `fact ${fact.id} invalid: ${check.errors.join(", ")}`);
    }

    const ids = snap.facts.map((f) => f.id);
    assert.ok(ids.includes("manifest:package.json"));
    assert.ok(ids.includes("framework:package.json:express"));
    assert.ok(ids.includes("test_runner:package.json#scripts.test"));
    assert.ok(ids.includes("test_file:tests/greet.test.js"));
    assert.ok(ids.includes("import:src/index.js->./greet.js"));

    const factsBefore = readFileSync(join(root, SKE_PATHS.facts), "utf8");
    const indexBefore = readFileSync(join(root, SKE_PATHS.index), "utf8");

    scanProject(root, { full: true, extractedAt: FIXED_TIME });
    assert.equal(readFileSync(join(root, SKE_PATHS.facts), "utf8"), factsBefore);
    assert.equal(readFileSync(join(root, SKE_PATHS.index), "utf8"), indexBefore);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("incremental scan invalidates only changed and deleted files", () => {
  const root = makeFixtureRepo();
  try {
    scanProject(root, { full: true, extractedAt: FIXED_TIME });
    const initialSnap = readSnapshot(root);
    const greetBefore = initialSnap.facts.find((f) => f.id === "module:src/greet.js");
    assert.ok(greetBefore);

    // Edit one file and commit.
    writeRel(root, "src/index.js", [
      'import { greet } from "./greet.js";',
      'import { format } from "./format.js";',
      "export function start() { return format(greet('world')); }",
      "",
    ].join("\n"));
    git(root, ["add", "src/index.js"]);
    git(root, ["commit", "-m", "update index imports"]);

    const inc = scanProject(root, { extractedAt: "2026-12-28T00:01:00.000Z" });
    assert.equal(inc.stats.mode, "incremental");
    assert.equal(inc.stats.rescannedFiles, 1);

    const afterEdit = readSnapshot(root);
    assert.ok(afterEdit.facts.some((f) => f.id === "import:src/index.js->./format.js"));
    const greetAfter = afterEdit.facts.find((f) => f.id === "module:src/greet.js");
    assert.equal(greetAfter.provenance.extractedAt, greetBefore.provenance.extractedAt, "untouched file fact should be preserved");

    // Delete a file (working tree change).
    rmSync(join(root, "tests/greet.test.js"));
    const incDel = scanProject(root, { extractedAt: "2026-12-28T00:02:00.000Z" });
    assert.equal(incDel.stats.mode, "incremental");
    assert.equal(incDel.stats.invalidatedFiles, 1);

    const afterDel = readSnapshot(root);
    assert.equal("tests/greet.test.js" in afterDel.index.files, false);
    assert.equal(afterDel.facts.some((f) => f.provenance.filePath === "tests/greet.test.js"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("scan falls back to full rescan when lastCommit is missing or invalid", () => {
  const root = makeFixtureRepo();
  try {
    scanProject(root, { full: true, extractedAt: FIXED_TIME });
    const indexPath = join(root, SKE_PATHS.index);
    const corrupted = JSON.parse(readFileSync(indexPath, "utf8"));
    corrupted.headCommit = "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef";
    writeFileSync(indexPath, `${JSON.stringify(corrupted, null, 2)}\n`, "utf8");

    const res = scanProject(root, { extractedAt: "2026-12-28T00:03:00.000Z" });
    assert.equal(res.stats.mode, "full");
    assert.match(res.stats.fallbackReason, /not found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("context retrieval selects relevant facts with provenance inside token budget", () => {
  const root = makeFixtureRepo();
  try {
    const missing = retrieveContext(root, { task: "greet" });
    assert.equal(missing.ok, false);

    scanProject(root, { full: true, extractedAt: FIXED_TIME });

    const ctx = retrieveContext(root, { task: "how does greet test work", budgetTokens: 1200 });
    assert.equal(ctx.ok, true);
    assert.ok(ctx.facts.length > 0);
    assert.ok(ctx.estimatedTokens <= 1200);
    assert.ok(ctx.facts.some((f) => f.provenance.filePath === "tests/greet.test.js" || f.provenance.filePath === "src/greet.js"));

    const tight = retrieveContext(root, { task: "greet test package", budgetTokens: 90 });
    assert.equal(tight.ok, true);
    assert.ok(tight.estimatedTokens <= 90);
    assert.equal(tight.truncated, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("regression: 'how does ske check work' avoids ruff check false-positive and marks direct_match vs related_dep", () => {
  const root = makeFixtureRepo();
  try {
    writeRel(root, "scripts/ske.mjs", [
      'import { helper } from "./helper.mjs";',
      "function runCheck(root) { return helper(root); }",
      "async function runMain() { return runCheck('.'); }",
      "",
    ].join("\n"));
    writeRel(root, "scripts/helper.mjs", "export function helper(x) { return x; }\n");
    writeRel(root, "examples/py-app/pyproject.toml", '[project]\nname = "py-app"\n[tool.ruff]\nline-length = 100\n');
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "add ske check and python tool"]);

    scanProject(root, { full: true, extractedAt: FIXED_TIME });
    const snap = readSnapshot(root);

    // Internal top-level functions extracted with verified provenance.symbol
    const runCheckFact = snap.facts.find((f) => f.id === "module:scripts/ske.mjs#runCheck");
    assert.ok(runCheckFact, "should extract top-level internal function runCheck");
    assert.equal(runCheckFact.confidence, "verified");
    assert.equal(runCheckFact.provenance.symbol, "runCheck");

    const runMainFact = snap.facts.find((f) => f.id === "module:scripts/ske.mjs#runMain");
    assert.ok(runMainFact, "should extract top-level async function runMain");

    // Weighted scoring should drop ruff check false-positive
    const ctx = retrieveContext(root, { task: "how does ske check work", budgetTokens: 1500 });
    assert.equal(ctx.ok, true);
    assert.ok(ctx.directCount > 0);
    assert.equal(
      ctx.facts.some((f) => f.value?.tool === "ruff" || String(f.value?.command ?? "").includes("ruff")),
      false,
      "ruff check should not appear for 'how does ske check work'",
    );
    assert.ok(
      ctx.facts.some((f) => f._reason === "direct_match" && f.provenance.filePath === "scripts/ske.mjs"),
      "scripts/ske.mjs should be a direct_match",
    );
    assert.ok(
      ctx.facts.some((f) => f._reason === "related_dep" && (f.provenance.filePath === "scripts/helper.mjs" || f.provenance.filePath === "package.json")),
      "1-hop dependency or manifest should be included as related_dep",
    );
    assert.ok(ctx.estimatedTokens <= 1500);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("incremental scan supports non-JS Python fixture repo", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-intel-py-"));
  try {
    git(root, ["init", "-b", "main"]);
    git(root, ["config", "user.name", "SKE Test"]);
    git(root, ["config", "user.email", "ske-test@example.com"]);
    writeRel(root, ".gitignore", ".venv/\n__pycache__/\n.ske/\n");
    writeRel(root, "pyproject.toml", '[project]\nname = "mini-py"\nrequires-python = ">=3.11"\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n');
    writeRel(root, "src/app.py", "import os\n\ndef compute(x):\n    return x + 1\n");
    writeRel(root, "src/util.py", "def helper(v):\n    return v\n");
    writeRel(root, "tests/test_app.py", "from src.app import compute\n\ndef test_compute():\n    assert compute(1) == 2\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial python fixture"]);

    const full = scanProject(root, { full: true, extractedAt: FIXED_TIME });
    assert.equal(full.stats.mode, "full");
    assert.equal(full.project.languages.python, 3);

    const snap1 = readSnapshot(root);
    assert.ok(snap1.facts.some((f) => f.id === "manifest:pyproject.toml"));
    assert.ok(snap1.facts.some((f) => f.id === "test_runner:pyproject.toml:pytest"));
    assert.ok(snap1.facts.some((f) => f.id === "import:tests/test_app.py->src.app"));
    const utilBefore = snap1.facts.find((f) => f.id === "module:src/util.py");
    assert.ok(utilBefore);

    // Edit one Python file and verify incremental invalidation.
    writeRel(root, "src/app.py", "import os\nfrom src.util import helper\n\ndef compute(x):\n    return helper(x) + 1\n");
    git(root, ["add", "src/app.py"]);
    git(root, ["commit", "-m", "import util in app"]);

    const inc = scanProject(root, { extractedAt: "2026-12-28T00:05:00.000Z" });
    assert.equal(inc.stats.mode, "incremental");
    assert.equal(inc.stats.rescannedFiles, 1);

    const snap2 = readSnapshot(root);
    assert.ok(snap2.facts.some((f) => f.id === "import:src/app.py->src.util"));
    const utilAfter = snap2.facts.find((f) => f.id === "module:src/util.py");
    assert.equal(utilAfter.provenance.extractedAt, utilBefore.provenance.extractedAt);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("per-file diversity cap reserves budget for related_dep when one file has many symbols", () => {
  const root = makeFixtureRepo();
  try {
    const manyFns = Array.from({ length: 22 }, (_, i) => `function alphaHelper${i}() { return ${i}; }`);
    writeRel(root, "scripts/alpha.mjs", [
      'import { shared } from "./shared.mjs";',
      "function alphaTarget() { return shared(); }",
      ...manyFns,
      "",
    ].join("\n"));
    writeRel(root, "scripts/shared.mjs", "export function shared() { return 42; }\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "add large alpha module"]);

    scanProject(root, { full: true, extractedAt: FIXED_TIME });
    const ctx = retrieveContext(root, { task: "alpha target", budgetTokens: 900 });
    assert.equal(ctx.ok, true);
    assert.ok(ctx.directCount > 0);
    assert.ok(ctx.relatedCount > 0, "related_dep should not be starved by a single large file");
    assert.equal(ctx.facts[0].provenance.symbol, "alphaTarget", "exact symbol + filePath hit should rank #1");
    assert.ok(ctx.estimatedTokens <= 900);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("incremental scan supports non-JS Go fixture repo", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-intel-go-"));
  try {
    git(root, ["init", "-b", "main"]);
    git(root, ["config", "user.name", "SKE Test"]);
    git(root, ["config", "user.email", "ske-test@example.com"]);
    writeRel(root, ".gitignore", "bin/\n.ske/\n");
    writeRel(root, "go.mod", "module example.com/minigo\n\ngo 1.22\n");
    writeRel(root, "main.go", 'package main\n\nimport "fmt"\n\nfunc main() { fmt.Println("hi") }\n');
    writeRel(root, "util.go", "package main\n\nfunc Add(a, b int) int { return a + b }\n");
    writeRel(root, "util_test.go", 'package main\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {}\n');
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "initial go fixture"]);

    const full = scanProject(root, { full: true, extractedAt: FIXED_TIME });
    assert.equal(full.stats.mode, "full");
    assert.equal(full.project.languages.go, 3);

    const snap1 = readSnapshot(root);
    assert.ok(snap1.facts.some((f) => f.id === "manifest:go.mod"));
    assert.ok(snap1.facts.some((f) => f.id === "test_runner:go.mod:test"));
    assert.ok(snap1.facts.some((f) => f.id === "test_file:util_test.go"));
    assert.ok(snap1.facts.some((f) => f.id === "import:main.go->fmt"));

    // Modify one Go file and verify incremental invalidation.
    writeRel(root, "main.go", 'package main\n\nimport "os"\n\nfunc main() { _ = os.Args }\n');
    git(root, ["add", "main.go"]);
    git(root, ["commit", "-m", "swap fmt for os"]);

    const inc = scanProject(root, { extractedAt: "2026-12-28T00:06:00.000Z" });
    assert.equal(inc.stats.mode, "incremental");
    assert.equal(inc.stats.rescannedFiles, 1);

    const snap2 = readSnapshot(root);
    assert.ok(snap2.facts.some((f) => f.id === "import:main.go->os"));
    assert.equal(snap2.facts.some((f) => f.id === "import:main.go->fmt"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
