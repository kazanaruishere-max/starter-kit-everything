import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");
const STACK_TRACE_RE = /\bat\s+(?:async\s+)?\S+\s*\([^)]*:\d+:\d+\)|\bat\s+\S+:\d+:\d+/;

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, ...rel.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempProject({ withGit = true, branch = "feat/resilience" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ske-resilience-"));
  const initRes = runSke(["init", root, "--tier", "strict"]);
  assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
  writeRel(root, "VERIFY.md", "# Verification\n\nConfigured.\n");
  writeRel(root, ".gitignore", ".ske/\nnode_modules/\ndist/\n");
  writeRel(root, "package.json", JSON.stringify({ name: "dirty-test", version: "1.0.0", type: "module" }, null, 2));
  writeRel(root, "src/index.mjs", "import { helper } from './helper.mjs';\nexport function run() { return helper(); }\n");
  writeRel(root, "src/helper.mjs", "export function helper() { return 'ok'; }\n");
  if (withGit) {
    git(root, ["init", "-b", "main"]);
    git(root, ["config", "user.name", "SKE Test"]);
    git(root, ["config", "user.email", "ske-test@example.com"]);
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "chore: initial"]);
    if (branch !== "main") {
      git(root, ["checkout", "-b", branch]);
    }
  }
  return root;
}

function assertNoStackTrace(output, label) {
  assert.doesNotMatch(output, STACK_TRACE_RE, `${label} must not leak raw stack trace:\n${output}`);
}

test("resilience: dirty git tree (modified, staged, untracked) and detached HEAD", () => {
  const root = makeTempProject({ withGit: true, branch: "feat/dirty" });
  try {
    const baseCommit = git(root, ["rev-parse", "HEAD"]);
    writeRel(root, "src/helper.mjs", "export function helper() { return 'modified-unstaged'; }\n");
    writeRel(root, "src/staged.mjs", "export const STAGED = 1;\n");
    git(root, ["add", "src/staged.mjs"]);
    writeRel(root, "src/untracked.mjs", "export const UNTRACKED = 2;\n");

    const scanRes = runSke(["scan", root, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
    const scanJson = JSON.parse(scanRes.stdout);
    assert.ok(scanJson.stats.totalFiles >= 5);

    const auditRes = runSke(["audit", root, "--json"]);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);
    assertNoStackTrace(auditRes.stderr, "audit dirty");

    const secRes = runSke(["secret-scan", "--root", root, "--json"]);
    assert.equal(secRes.status, 0, secRes.stderr || secRes.stdout);
    assertNoStackTrace(secRes.stderr, "secret-scan dirty");

    const pktPath = join(root, ".ske", "pkt.json");
    writeRel(
      root,
      ".ske/pkt.json",
      JSON.stringify({
        id: "DIRTY-1",
        objective: "Check dirty repo handling",
        baseCommit,
        status: "in_progress",
        dependencies: [],
        allowedPaths: ["src/**"],
        forbiddenPaths: [],
        riskTier: "B",
        acceptanceCriteria: ["runs cleanly"],
        verificationCommands: ["node --test"],
      }),
    );
    const guardRes = runSke(["guard", "--root", root, "--packet", pktPath, "--json"]);
    assert.equal(guardRes.status, 0, guardRes.stderr || guardRes.stdout);

    // Detached HEAD must also work cleanly without stack traces.
    git(root, ["checkout", "--detach", baseCommit]);
    const detachedScan = runSke(["scan", root, "--json"]);
    assert.equal(detachedScan.status, 0, detachedScan.stderr || detachedScan.stdout);
    const detachedJson = JSON.parse(detachedScan.stdout);
    assert.equal(detachedJson.project.branch, "HEAD");
    assertNoStackTrace(detachedScan.stderr, "scan detached");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resilience: non-git folder runs scan, check, audit, secret-scan, preflight cleanly", () => {
  const root = makeTempProject({ withGit: false });
  try {
    const checkRes = runSke(["check", root]);
    assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);

    const scanRes = runSke(["scan", root, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
    const scanJson = JSON.parse(scanRes.stdout);
    assert.equal(scanJson.project.isGitRepo, false);

    const auditRes = runSke(["audit", root, "--json"]);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);

    const secRes = runSke(["secret-scan", "--root", root, "--json"]);
    assert.equal(secRes.status, 0, secRes.stderr || secRes.stdout);

    const preRes = runSke(["preflight", "--root", root]);
    assert.equal(preRes.status, 1, "fresh discovery template blocks preflight with exit 1");
    assertNoStackTrace(preRes.stderr + preRes.stdout, "preflight non-git");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resilience: merge conflict markers, corrupt config, invalid packet JSON, and corrupt .ske cache", () => {
  const root = makeTempProject({ withGit: true });
  try {
    // 1. File containing merge conflict markers
    writeRel(
      root,
      "src/conflict.mjs",
      "export function pick() {\n<<<<<<< HEAD\n  return 'a';\n=======\n  return 'b';\n>>>>>>> branch\n}\n",
    );
    const auditConflict = runSke(["audit", root, "--json"]);
    assert.equal(auditConflict.status, 0, auditConflict.stderr || auditConflict.stdout);
    assertNoStackTrace(auditConflict.stderr, "audit conflict markers");

    // 2. Corrupt/truncated ske.config.json
    writeRel(root, "ske.config.json", '{"version": 1, "preset": "stan');
    const checkCorrupt = runSke(["check", root, "--mode", "project"]);
    assert.equal(checkCorrupt.status, 1);
    assert.match(checkCorrupt.stdout + checkCorrupt.stderr, /Invalid JSON/i);
    assertNoStackTrace(checkCorrupt.stdout + checkCorrupt.stderr, "check corrupt config");

    // Restore valid config
    runSke(["init", root, "--preset", "standard", "--force"]);

    // 3. Invalid task packet JSON
    const badPkt = join(root, "bad-packet.json");
    writeFileSync(badPkt, "{ invalid json", "utf8");
    const guardBadPkt = runSke(["guard", "--root", root, "--packet", badPkt]);
    assert.equal(guardBadPkt.status, 1);
    assert.match(guardBadPkt.stdout + guardBadPkt.stderr, /invalid JSON|parse|packet/i);
    assertNoStackTrace(guardBadPkt.stdout + guardBadPkt.stderr, "guard invalid packet");
    rmSync(badPkt, { force: true });

    // 4. Corrupt/truncated .ske/ cache files (must rebuild safely without corrupting user files)
    const userSrcBefore = readFileSync(join(root, "src/index.mjs"), "utf8");
    writeRel(root, ".ske/state/project.json", "{corrupt");
    writeRel(root, ".ske/state/index.json", JSON.stringify({ files: "not-an-object", headCommit: "deadbeef" }));
    writeRel(root, ".ske/memory/project-facts.jsonl", "{\"broken\":\nnot-json\n");

    const rebuildScan = runSke(["scan", root, "--json"]);
    assert.equal(rebuildScan.status, 0, rebuildScan.stderr || rebuildScan.stdout);
    const rebuildJson = JSON.parse(rebuildScan.stdout);
    assert.equal(rebuildJson.stats.mode, "full", "corrupt .ske/ cache must trigger full rebuild");
    assert.equal(readFileSync(join(root, "src/index.mjs"), "utf8"), userSrcBefore, "user source file must stay untouched");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resilience: monorepo with large ignored node_modules/ and dist/ directories", () => {
  const root = makeTempProject({ withGit: true });
  try {
    writeRel(root, "apps/web/index.mjs", "import { sum } from '../../packages/core/math.mjs';\nexport const out = sum(1, 2);\n");
    writeRel(root, "packages/core/math.mjs", "export function sum(a, b) { return a + b; }\n");

    // Populate large ignored directories with dummy files (including fake secret-like text and trap strings).
    for (let i = 0; i < 60; i += 1) {
      const dummyToken = ["FAKE", "DUMMY", "TOKEN", "SHOULD", "BE", "IGNORED", i].join("_");
      writeRel(
        root,
        `node_modules/fake-pkg-${i}/index.js`,
        `const apiKey = "${dummyToken}"; const url = "http://localhost:9999";\n`,
      );
      writeRel(
        root,
        `dist/chunk-${i}.js`,
        `// FIXME ignored build artifact ${i}\nexport const c = ${i};\n`,
      );
    }

    const scanRes = runSke(["scan", root, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
    const indexDoc = JSON.parse(readFileSync(join(root, ".ske/state/index.json"), "utf8"));
    const indexedPaths = Object.keys(indexDoc.files);
    assert.ok(indexedPaths.includes("apps/web/index.mjs"));
    assert.ok(indexedPaths.includes("packages/core/math.mjs"));
    assert.equal(indexedPaths.some((p) => p.includes("node_modules/") || p.includes("dist/")), false);

    const auditRes = runSke(["audit", root, "--json"]);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);
    const auditJson = JSON.parse(auditRes.stdout);
    assert.equal(
      auditJson.findings.some((f) => f.file.includes("node_modules/") || f.file.includes("dist/")),
      false,
    );

    const secRes = runSke(["secret-scan", "--root", root, "--json"]);
    assert.equal(secRes.status, 0, secRes.stderr || secRes.stdout);
    const secJson = JSON.parse(secRes.stdout);
    assert.equal(secJson.findings.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resilience: read-only commands never mutate user source files", () => {
  const root = makeTempProject({ withGit: true });
  const externalPkt = mkdtempSync(join(tmpdir(), "ske-ro-pkt-"));
  try {
    const baseCommit = git(root, ["rev-parse", "HEAD"]);
    const watched = ["AGENTS.md", "VERIFY.md", "ske.config.json", "src/index.mjs", "src/helper.mjs"];
    const before = Object.fromEntries(watched.map((rel) => [rel, readFileSync(join(root, rel), "utf8")]));

    const pktPath = join(externalPkt, "pkt.json");
    writeFileSync(
      pktPath,
      JSON.stringify({
        id: "RO-1",
        objective: "Read-only verification",
        baseCommit,
        status: "verified",
        dependencies: [],
        allowedPaths: ["src/**"],
        forbiddenPaths: [],
        riskTier: "A",
        acceptanceCriteria: ["no mutations"],
        verificationCommands: ["node --test"],
      }),
      "utf8",
    );

    // Snapshot .ske/ state created by init (--mode local) so we verify read-only commands do not mutate it.
    const skeManifestPath = join(root, ".ske/state/managed-manifest.json");
    const skeManifestBefore = existsSync(skeManifestPath) ? readFileSync(skeManifestPath, "utf8") : null;

    assert.equal(runSke(["check", root]).status, 0);
    assert.equal(runSke(["secret-scan", "--root", root, "--json"]).status, 0);
    runSke(["preflight", "--root", root]); // exit 1 expected on fresh template
    assert.equal(runSke(["audit", root, "--json"]).status, 0);
    assert.equal(runSke(["guard", "--root", root, "--packet", pktPath, "--json"]).status, 0);
    assert.equal(runSke(["release-prep", "--root", root, "--tag", "v0.1.0-test"]).status, 0);

    // Confirm read-only commands did not mutate managed-manifest.json or create scan index.
    assert.equal(existsSync(join(root, ".ske/state/project.json")), false, "read-only commands must not create scan cache");
    assert.equal(
      existsSync(skeManifestPath) ? readFileSync(skeManifestPath, "utf8") : null,
      skeManifestBefore,
      "read-only commands must not mutate managed-manifest.json",
    );

    // scan intentionally persists .ske/, but must never mutate user source files.
    assert.equal(runSke(["scan", root, "--json"]).status, 0);
    assert.equal(existsSync(join(root, ".ske/state/project.json")), true, "scan persists .ske/");

    for (const rel of watched) {
      assert.equal(readFileSync(join(root, rel), "utf8"), before[rel], `${rel} must remain unchanged`);
    }
  } finally {
    rmSync(externalPkt, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
