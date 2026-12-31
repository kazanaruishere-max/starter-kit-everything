import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { adoptProject } from "../scripts/intel/adopt.mjs";
import { auditProject } from "../scripts/intel/audit.mjs";
import { loadTsPathConfigs, resolveImportTarget } from "../scripts/intel/impact.mjs";
import { scanProject } from "../scripts/intel/store.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTmpDir(prefix = "ske-intel-acc-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, relPath, content) {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function loadRegistryProfileIds() {
  const raw = readFileSync(join(REPO_ROOT, "docs", "registry", "project-profiles.json"), "utf8");
  const parsed = JSON.parse(raw);
  return new Set(parsed.profiles.map((p) => p.id));
}

test("Fix 1: Python absolute internal imports resolve and unused modules stay orphan", () => {
  const root = makeTmpDir("ske-intel-py-");
  try {
    writeRel(root, "engine/__init__.py", "");
    writeRel(root, "engine/main.py", "from engine.execution.pipeline import run\n\nif __name__ == '__main__':\n    run()\n");
    writeRel(root, "engine/execution/__init__.py", "");
    writeRel(root, "engine/execution/pipeline.py", "def run():\n    return 1\n");
    writeRel(root, "engine/unused_mod.py", "def unused():\n    return 0\n");

    const audit = auditProject(root);
    const orphans = audit.orphanCandidates.map((c) => c.file);

    assert.ok(!orphans.includes("engine/execution/pipeline.py"), "imported Python module must not be orphan");
    assert.ok(orphans.includes("engine/unused_mod.py"), "unreferenced Python module must remain orphan");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 1: TS/JS tsconfig.json paths resolve in root & sub-project and block traversal", () => {
  const root = makeTmpDir("ske-intel-ts-");
  try {
    // Root tsconfig with JSON comments, trailing comma, and traversal attempt.
    writeRel(
      root,
      "tsconfig.json",
      [
        "{",
        "  // comment line",
        "  \"compilerOptions\": {",
        "    \"baseUrl\": \".\",",
        "    \"paths\": {",
        "      \"@/*\": [\"./src/*\"],",
        "      \"@escape/*\": [\"../outside/*\"],",
        "    },",
        "  },",
        "}",
      ].join("\n"),
    );
    writeRel(root, "src/index.ts", "import { help } from '@/lib/helper';\nexport const out = help();\n");
    writeRel(root, "src/lib/helper.ts", "export function help() { return 'ok'; }\n");
    writeRel(root, "src/lib/dead.ts", "export function dead() { return 'no'; }\n");

    // Monorepo sub-project with its own tsconfig.json.
    writeRel(
      root,
      "apps/web/tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@/*": ["./src/*"] },
        },
      }),
    );
    writeRel(root, "apps/web/src/index.ts", "import { fmt } from '@/utils/fmt';\nexport const v = fmt();\n");
    writeRel(root, "apps/web/src/utils/fmt.ts", "export function fmt() { return 'formatted'; }\n");
    writeRel(root, "apps/web/src/utils/unused.ts", "export function unused() { return 'x'; }\n");

    const tsConfigs = loadTsPathConfigs(root);
    const known = new Set([
      "src/index.ts",
      "src/lib/helper.ts",
      "src/lib/dead.ts",
      "apps/web/src/index.ts",
      "apps/web/src/utils/fmt.ts",
      "apps/web/src/utils/unused.ts",
      "../outside/secret.ts",
    ]);

    assert.equal(resolveImportTarget("src/index.ts", "@/lib/helper", known, { tsConfigs }), "src/lib/helper.ts");
    assert.equal(resolveImportTarget("apps/web/src/index.ts", "@/utils/fmt", known, { tsConfigs }), "apps/web/src/utils/fmt.ts");
    assert.equal(resolveImportTarget("src/index.ts", "@escape/secret", known, { tsConfigs }), null);

    const audit = auditProject(root);
    const orphans = audit.orphanCandidates.map((c) => c.file);
    assert.ok(!orphans.includes("src/lib/helper.ts"), "root @/ helper must not be orphan");
    assert.ok(!orphans.includes("apps/web/src/utils/fmt.ts"), "sub-project @/ util must not be orphan");
    assert.ok(orphans.includes("src/lib/dead.ts"), "unused root TS file must remain orphan");
    assert.ok(orphans.includes("apps/web/src/utils/unused.ts"), "unused sub-project TS file must remain orphan");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 2: scanner indexes requirements.txt at depth 2 with framework facts and skips .venv", () => {
  const root = makeTmpDir("ske-intel-req-");
  try {
    writeRel(
      root,
      "v3/worker-python/requirements.txt",
      [
        "# Worker dependencies",
        "-r base.txt",
        "--index-url https://example.invalid/simple",
        "fastapi[standard]>=0.115.0",
        "onnxruntime==1.20.0 ; python_version >= '3.10'",
        "pytesseract>=0.3.13",
      ].join("\n"),
    );
    writeRel(root, ".venv/requirements.txt", "flask==3.0.0\n");

    const { snapshot } = scanProject(root, { persist: false });
    const facts = snapshot.facts;

    assert.ok(
      facts.some((f) => f.type === "manifest" && f.provenance?.filePath === "v3/worker-python/requirements.txt"),
      "requirements.txt manifest fact must be indexed",
    );
    const frameworks = facts
      .filter((f) => f.type === "framework" && f.provenance?.filePath === "v3/worker-python/requirements.txt")
      .map((f) => f.value?.name);
    assert.ok(frameworks.includes("fastapi"), "fastapi framework fact must be extracted");
    assert.ok(frameworks.includes("onnxruntime"), "onnxruntime framework fact must be extracted");
    assert.ok(frameworks.includes("pytesseract"), "pytesseract framework fact must be extracted");
    assert.ok(
      !facts.some((f) => String(f.provenance?.filePath ?? "").startsWith(".venv/")),
      ".venv/ must remain ignored",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: adopt finds depth 2-3 manifests, reads >64KB uv.lock for ML/ONNX, and stays zero-write", () => {
  const root = makeTmpDir("ske-intel-adopt-");
  try {
    writeRel(root, "engine/watchdog/go.mod", "module example.com/watchdog\n\ngo 1.22\n");
    writeRel(root, "engine/analysis_engine/rust/Cargo.toml", "[package]\nname = \"analysis_engine\"\nversion = \"0.1.0\"\n");
    writeRel(root, "v3/worker-python/requirements.txt", "fastapi==0.115.0\n");
    writeRel(root, "models/classifier.onnx", "onnx-stub");

    // Ignored directories that must not be scanned.
    writeRel(root, "data/requirements.txt", "torch==2.5.0\n");
    writeRel(root, "node_modules/pkg/package.json", JSON.stringify({ name: "pkg", dependencies: { openai: "^4.0.0" } }));
    writeRel(root, ".opencode/package.json", JSON.stringify({ name: "opencode", dependencies: { anthropic: "^1.0.0" } }));

    // Synthetic uv.lock > 64 KB with onnxruntime past byte offset 75 KB.
    const filler = Array.from({ length: 1600 }, (_, i) => `[[package]]\nname = "filler-${i}"\nversion = "1.0.0"\n`).join("\n");
    const uvLock = `${filler}\n[[package]]\nname = "onnxruntime"\nversion = "1.20.0"\n`;
    assert.ok(uvLock.length > 75 * 1024, "synthetic uv.lock must exceed 75 KB");
    writeRel(root, "uv.lock", uvLock);

    const res = adoptProject(root);
    assert.equal(res.readOnly, true);
    assert.equal(res.cacheWritten, null);
    assert.equal(existsSync(join(root, ".ske")), false, "default adopt must not create .ske/");

    const manifestPaths = res.summary.manifests.map((m) => m.path);
    assert.ok(manifestPaths.includes("engine/watchdog/go.mod"));
    assert.ok(manifestPaths.includes("engine/analysis_engine/rust/Cargo.toml"));
    assert.ok(manifestPaths.includes("v3/worker-python/requirements.txt"));
    assert.ok(!manifestPaths.some((p) => p.startsWith("data/") || p.startsWith("node_modules/") || p.startsWith(".opencode/")));

    assert.equal(res.aiLlmAdvisory?.detected, true);
    assert.ok(res.aiLlmAdvisory.mlSignals.includes("onnxruntime"), "onnxruntime in >64KB uv.lock must be detected");
    assert.ok(res.aiLlmAdvisory.mlSignals.includes(".onnx"), "tracked/indexed .onnx file must be detected");
    assert.ok(!res.aiLlmAdvisory.mlSignals.includes("torch"), "data/requirements.txt must be skipped");
    assert.ok(!res.aiLlmAdvisory.llmSignals.includes("openai"), "node_modules/ must be skipped");
    assert.ok(!res.aiLlmAdvisory.llmSignals.includes("anthropic"), ".opencode/ must be skipped");

    const validIds = loadRegistryProfileIds();
    assert.ok(res.suggestedProfiles.length > 0);
    for (const sp of res.suggestedProfiles) {
      assert.ok(validIds.has(sp.id), `suggested profile '${sp.id}' must exist in project-profiles.json`);
    }
    assert.ok(res.suggestedProfiles.some((sp) => sp.id === "backend-api"), "fastapi must suggest backend-api");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 4: audit excludes benchmark fixtures from production orphans while keeping scripts/ orphans", () => {
  const root = makeTmpDir("ske-intel-audit-");
  try {
    writeRel(root, "benchmarks/fixtures/BF-01/grade.mjs", "export function grade() { return true; }\n");
    writeRel(root, "benchmarks/wave2-fixtures/W2-01/grade.mjs", "export function grade2() { return true; }\n");
    writeRel(root, "scripts/dead_helper.mjs", "export function deadHelper() { return 42; }\n");

    const audit = auditProject(root);
    const orphans = audit.orphanCandidates.map((c) => c.file);

    assert.ok(!orphans.includes("benchmarks/fixtures/BF-01/grade.mjs"), "benchmark fixture must not count as production orphan");
    assert.ok(!orphans.includes("benchmarks/wave2-fixtures/W2-01/grade.mjs"), "wave2 fixture must not count as production orphan");
    assert.equal(audit.summary.excludedFixtures, 2);
    assert.ok(orphans.includes("scripts/dead_helper.mjs"), "production orphan in scripts/ must remain visible");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Guardrail: core always-loaded files untouched and ske check within budget", () => {
  const protectedFiles = [
    "AGENTS.md",
    "GEMINI.md",
    "CLAUDE.md",
    "templates/core-instructions.json",
    ".handoff/STATE.md",
  ];
  const diff = spawnSync("git", ["diff", "--stat", "--", ...protectedFiles], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (diff.status === 0) {
    assert.equal(diff.stdout.trim(), "", "protected always-loaded files must have 0 byte diff");
  }

  const check = spawnSync(process.execPath, [SKE_BIN, "check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  assert.equal(check.status, 0, `ske check failed: ${check.stderr || check.stdout}`);
  const match = check.stdout.match(/total[=:\s]+(\d+)\s*(?:\/\s*2000|\s*tokens?)/i)
    ?? check.stdout.match(/(\d+)\s*\/\s*2000/);
  assert.ok(match, `could not parse token budget from ske check output: ${check.stdout}`);
  const tokens = Number(match[1]);
  assert.ok(tokens > 0 && tokens <= 1200, `expected 0 < tokens <= 1200, got ${tokens}`);
});
