import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

const TARGET_MS = 500;
const HARD_CI_LIMIT_MS = 2500;

function walkMjs(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkMjs(full, out);
    else if (entry.isFile() && entry.name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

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
  const root = mkdtempSync(join(tmpdir(), "ske-perf-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Perf"]);
  git(root, ["config", "user.email", "ske-perf@example.com"]);
  writeRel(root, ".gitignore", ".ske/\n");
  writeRel(root, "package.json", JSON.stringify({ name: "perf-app", version: "1.0.0", type: "module" }, null, 2));
  writeRel(root, "src/index.mjs", "export function add(a, b) { return a + b; }\n");
  writeRel(root, "src/util.mjs", "export const VERSION = '1.0.0';\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial commit"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "-b", "feat/perf"]);
  return { root, baseCommit };
}

test("package.json declares zero runtime dependencies", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  const deps = Object.keys(pkg.dependencies ?? {});
  assert.equal(deps.length, 0, `Expected 0 runtime dependencies, found: ${deps.join(", ")}`);
});

test("scripts/**/*.mjs only import node:* builtins or relative modules", () => {
  const scriptsDir = join(REPO_ROOT, "scripts");
  const files = walkMjs(scriptsDir);
  assert.ok(files.length > 0, "expected .mjs files under scripts/");

  const importRe = /(?:^|\r?\n)\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicImportRe = /import\s*\(\s*["']([^"']+)["']\s*\)/g;
  const badImports = [];

  for (const file of files) {
    const rel = relative(REPO_ROOT, file).split(sep).join("/");
    const content = readFileSync(file, "utf8");
    for (const re of [importRe, dynamicImportRe]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(content)) !== null) {
        const spec = match[1];
        const allowed = spec.startsWith("node:") || spec.startsWith("./") || spec.startsWith("../");
        if (!allowed) badImports.push(`${rel}: ${spec}`);
      }
    }
  }

  assert.deepEqual(badImports, [], `External non-node:* imports found: ${badImports.join("; ")}`);
});

test("performance budget: ske scan (incremental) and ske guard stay within CI budget", () => {
  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-perf-pkt-"));
  try {
    // Prime full scan first so the next run is incremental.
    const prime = spawnSync(process.execPath, [SKE_CLI, "scan", root, "--full"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(prime.status, 0, prime.stderr || prime.stdout);

    // Measure incremental scan after a single-file edit.
    writeRel(root, "src/index.mjs", "export function add(a, b) { return Number(a) + Number(b); }\n");
    const t0 = performance.now();
    const scanRes = spawnSync(process.execPath, [SKE_CLI, "scan", root], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const scanMs = performance.now() - t0;
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);

    // Measure ske guard.
    const packetPath = join(packetDir, "task.json");
    writeFileSync(
      packetPath,
      JSON.stringify({
        id: "TASK-PERF-1",
        objective: "Perf budget verification",
        baseCommit,
        status: "in_progress",
        dependencies: [],
        allowedPaths: ["src/**"],
        forbiddenPaths: [],
        riskTier: "B",
        acceptanceCriteria: ["within budget"],
        verificationCommands: ["npm test"],
      }, null, 2),
      "utf8",
    );

    const t1 = performance.now();
    const guardRes = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    const guardMs = performance.now() - t1;
    assert.equal(guardRes.status, 0, guardRes.stderr || guardRes.stdout);

    console.log(
      `perf-budget: scan_incremental=${scanMs.toFixed(1)}ms (target <${TARGET_MS}ms, limit <${HARD_CI_LIMIT_MS}ms); guard=${guardMs.toFixed(1)}ms (target <${TARGET_MS}ms, limit <${HARD_CI_LIMIT_MS}ms)`,
    );

    assert.ok(scanMs < HARD_CI_LIMIT_MS, `ske scan incremental took ${scanMs.toFixed(1)}ms (limit ${HARD_CI_LIMIT_MS}ms)`);
    assert.ok(guardMs < HARD_CI_LIMIT_MS, `ske guard took ${guardMs.toFixed(1)}ms (limit ${HARD_CI_LIMIT_MS}ms)`);
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
