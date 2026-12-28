import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { auditProject } from "../scripts/intel/audit.mjs";
import { getAdapterForFile, extractWithAdapter } from "../scripts/intel/adapters/index.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempRepo() {
  const root = mkdtempSync(join(tmpdir(), "ske-audit-"));
  writeRel(root, ".gitignore", ".ske/\n");
  writeRel(
    root,
    "package.json",
    JSON.stringify({
      name: "audit-fixture",
      version: "1.0.0",
      type: "module",
      main: "src/entry.mjs",
      devDependencies: {
        knip: "^5.0.0",
        eslint: "^9.0.0",
      },
    }, null, 2),
  );
  return root;
}

test("language adapters follow uniform contract and route by extension", () => {
  const js = getAdapterForFile("src/app.mjs");
  const py = getAdapterForFile("src/app.py");
  const go = getAdapterForFile("src/main.go");
  const rs = getAdapterForFile("src/lib.rs");
  const unknown = getAdapterForFile("notes.xyz");

  for (const adapter of [js, py, go, rs, unknown]) {
    assert.equal(typeof adapter.name, "string");
    assert.ok(Array.isArray(adapter.extensions));
    assert.equal(typeof adapter.extract, "function");
  }
  assert.equal(js.name, "js-ts");
  assert.equal(py.name, "python");
  assert.equal(go.name, "go");
  assert.equal(rs.name, "rust");
  assert.equal(unknown.name, "generic");

  const extracted = extractWithAdapter(
    'import { foo } from "./foo.mjs";\nexport function bar() {}\nfunction helper() {}\n',
    "src/sample.mjs",
  );
  assert.equal(extracted.adapter, "js-ts");
  assert.deepEqual(extracted.imports, ["./foo.mjs"]);
  assert.deepEqual(extracted.exports, ["bar"]);
  assert.deepEqual(extracted.internalFunctions, ["helper"]);
});

test("audit flags unimported source file as orphan candidate and excludes entrypoints/imported files", () => {
  const root = makeTempRepo();
  try {
    writeRel(root, "src/index.mjs", 'import { used } from "./used.mjs";\nexport { used };\n');
    writeRel(root, "src/entry.mjs", 'import { used } from "./used.mjs";\nconsole.log(used());\n');
    writeRel(root, "src/used.mjs", "export function used() { return 42; }\n");
    writeRel(root, "src/orphan.mjs", "export function unused() { return 0; }\n");
    writeRel(root, "tests/orphan.test.mjs", "export const ignored = true;\n");

    const result = auditProject(root);
    assert.equal(result.ok, true);
    const orphanFiles = result.orphanCandidates.map((c) => c.file);
    assert.ok(orphanFiles.includes("src/orphan.mjs"), `expected src/orphan.mjs in ${orphanFiles.join(", ")}`);
    assert.ok(!orphanFiles.includes("src/used.mjs"), "imported file must not be flagged as orphan");
    assert.ok(!orphanFiles.includes("src/index.mjs"), "index entrypoint must not be flagged as orphan");
    assert.ok(!orphanFiles.includes("src/entry.mjs"), "manifest main entrypoint must not be flagged as orphan");
    assert.ok(!orphanFiles.includes("tests/orphan.test.mjs"), "test file must not be flagged as orphan");

    const orphanEntry = result.orphanCandidates.find((c) => c.file === "src/orphan.mjs");
    assert.equal(orphanEntry.status, "candidate");
    assert.equal(orphanEntry.label, "orphan candidate");
    assert.equal(orphanEntry.severity, "info");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("audit detects hardcoded traps in production code and ignores tests/docs", () => {
  const root = makeTempRepo();
  try {
    writeRel(
      root,
      "src/config.mjs",
      [
        'export const winPath = "C:\\\\Users\\\\dev\\\\secret.txt";',
        'export const macPath = "/Users/dev/project/file.txt";',
        'export const url = "http://localhost:3000/api";',
        'export const envUrl = process.env.API_URL || "http://127.0.0.1:4000";',
        "// FIXME: replace temporary endpoint",
      ].join("\n"),
    );
    writeRel(
      root,
      "tests/config.test.mjs",
      'export const testPath = "C:\\\\Users\\\\dev\\\\fixture.txt";\nexport const testUrl = "http://localhost:9999";\n',
    );
    writeRel(root, "docs/setup.md", "Example path: /Users/dev/demo and http://localhost:3000\n");

    const result = auditProject(root);
    const localPaths = result.findings.filter((f) => f.kind === "hardcoded_local_path");
    const loopbacks = result.findings.filter((f) => f.kind === "hardcoded_loopback");
    const markers = result.findings.filter((f) => f.kind === "todo_marker");

    assert.equal(localPaths.length, 2, `expected 2 local paths, got ${JSON.stringify(localPaths)}`);
    assert.ok(localPaths.every((f) => f.severity === "high" && f.file === "src/config.mjs"));

    assert.equal(loopbacks.length, 1, `expected 1 loopback without env fallback, got ${JSON.stringify(loopbacks)}`);
    assert.equal(loopbacks[0].severity, "medium");
    assert.equal(loopbacks[0].file, "src/config.mjs");

    assert.equal(markers.length, 1);
    assert.equal(markers[0].severity, "info");
    assert.equal(result.hasHighSeverity, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("audit recommends native tools detected from package.json", () => {
  const root = makeTempRepo();
  try {
    const result = auditProject(root);
    const names = result.recommendedTools.map((t) => t.tool);
    assert.ok(names.includes("knip"), `expected knip in ${names.join(", ")}`);
    assert.ok(names.includes("eslint"), `expected eslint in ${names.join(", ")}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CLI ske audit --json exits 0 by default and --strict exits 1 on high severity", () => {
  const root = makeTempRepo();
  try {
    writeRel(root, "src/bad.mjs", 'export const homeDir = "/Users/alice/app";\n');

    const defaultRun = spawnSync(process.execPath, [SKE_CLI, "audit", root, "--json"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(defaultRun.status, 0, defaultRun.stderr || defaultRun.stdout);
    const parsed = JSON.parse(defaultRun.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.hasHighSeverity, true);
    assert.equal(parsed.summary.high, 1);

    const strictRun = spawnSync(process.execPath, [SKE_CLI, "audit", root, "--json", "--strict"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(strictRun.status, 1, "expected exit code 1 under --strict with high finding");
    const strictParsed = JSON.parse(strictRun.stdout);
    assert.equal(strictParsed.hasHighSeverity, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
