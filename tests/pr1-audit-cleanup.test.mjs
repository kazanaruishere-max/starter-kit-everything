import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeFileInRoot, isWithinRoot, readPackageVersion } from "../scripts/fs-safe.mjs";
import { evaluateGuard } from "../scripts/governance.mjs";
import { handleJsonRpcMessage, SERVER_INFO } from "../scripts/mcp-server.mjs";
import { evaluatePreflight } from "../scripts/preflight.mjs";
import { scanFile } from "../scripts/intel/scanner.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");
const PKG_VERSION = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).version;

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function initGit(cwd, branch = "feat/test") {
  assert.equal(spawnSync("git", ["init", "-b", branch], { cwd, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.name", "SKE Test"], { cwd, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["config", "user.email", "ske@example.com"], { cwd, encoding: "utf8" }).status, 0);
}

test("DR-08: ske --version, -v, and MCP SERVER_INFO match package.json version", () => {
  assert.equal(readPackageVersion(REPO_ROOT), PKG_VERSION);
  assert.equal(SERVER_INFO.version, PKG_VERSION);

  for (const flag of ["--version", "-v"]) {
    const res = runSke([flag], tmpdir());
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.stdout.trim(), PKG_VERSION);
  }
});

test("BUG-01 & BUG-12: check, scan, audit default to process.cwd() and check supports --json", () => {
  const proj = makeTempDir("ske-pr1-cwd-");
  try {
    const initRes = runSke(["init", proj, "--preset", "standard"], tmpdir());
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    writeFileSync(join(proj, "app.mjs"), "export function greet() { return 'hi'; }\n", "utf8");

    // Run WITHOUT explicit [root] from inside target project cwd.
    const checkRes = runSke(["check", "--json"], proj);
    assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);
    const checkJson = JSON.parse(checkRes.stdout);
    assert.equal(checkJson.ok, true);
    assert.equal(checkJson.mode, "project");
    assert.equal(realpathSync(checkJson.root), realpathSync(proj));

    const scanRes = runSke(["scan", "--json"], proj);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
    const scanJson = JSON.parse(scanRes.stdout);
    assert.ok(scanJson.stats.totalFiles >= 6);

    const auditRes = runSke(["audit", "--json"], proj);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);
    const auditJson = JSON.parse(auditRes.stdout);
    assert.equal(realpathSync(auditJson.root), realpathSync(proj));
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
});

test("BUG-04 & BUG-05: context supports --root/--task=/--budget= and flags fail fast when empty", () => {
  const proj = makeTempDir("ske-pr1-ctx-");
  try {
    writeFileSync(join(proj, "auth.mjs"), "export function verifySession(tok) { return Boolean(tok); }\n", "utf8");
    const scanRes = runSke(["scan", proj, "--json"], tmpdir());
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);

    const ctxRes = runSke(
      ["context", "--root", proj, "--task=verifySession", "--budget=800", "--json"],
      tmpdir(),
    );
    assert.equal(ctxRes.status, 0, ctxRes.stderr || ctxRes.stdout);
    const ctxJson = JSON.parse(ctxRes.stdout);
    assert.equal(ctxJson.ok, true);
    assert.equal(ctxJson.budgetTokens, 800);

    // Flag-swallowing / missing value checks must exit 2 without stack traces.
    for (const badArgs of [
      ["e2e", "--cmd", "--json"],
      ["e2e", "--timeout", "--json"],
      ["audit", "--severity", "--json"],
      ["guard", "--packet", "p.json", "--base", "--json"],
      ["context", "--task", "--json"],
    ]) {
      const r = runSke(badArgs, tmpdir());
      assert.equal(r.status, 2, `expected exit 2 for ${badArgs.join(" ")}, got ${r.status}: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /\bat\s+\S+:\d+:\d+/);
    }
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
});

test("BUG-06: ske hooks --root <dir> --install configures target git repo", () => {
  const repo = makeTempDir("ske-pr1-hooks-");
  try {
    initGit(repo, "feat/hooks");
    const res = runSke(["hooks", "--root", repo, "--install"], tmpdir());
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /core\.hooksPath=hooks/);
    const getCfg = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: repo, encoding: "utf8" });
    assert.equal(getCfg.stdout.trim(), "hooks");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("BUG-08 & BUG-09: isWithinRoot allows ..notes.txt, blocks traversal and symlink escapes in guard/mcp", () => {
  const root = makeTempDir("ske-pr1-safe-");
  const outside = makeTempDir("ske-pr1-outside-");
  try {
    assert.equal(isWithinRoot(root, join(root, "..notes.txt")), true);
    assert.equal(isWithinRoot(root, join(root, "..")), false);
    assert.equal(isWithinRoot(root, resolve(root, "../escape.txt")), false);

    writeFileSync(join(root, "..notes.txt"), "safe note\n", "utf8");
    const okSafe = assertSafeFileInRoot(root, "..notes.txt", { mustExist: true });
    assert.equal(okSafe.ok, true);

    const extPacket = join(outside, "pkt.json");
    writeFileSync(extPacket, "{}", "utf8");

    initGit(root, "feat/safe");
    writeFileSync(join(root, "README.md"), "# demo\n", "utf8");
    spawnSync("git", ["add", "."], { cwd: root });
    spawnSync("git", ["commit", "-m", "init"], { cwd: root });

    // Symlink escape packet test (skip gracefully only if OS forbids symlink creation).
    const linkPath = join(root, "linked-pkt.json");
    let symlinkCreated = false;
    try {
      symlinkSync(extPacket, linkPath, "file");
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }

    const travGuard = evaluateGuard(root, { packetPath: "../escape.json" });
    assert.equal(travGuard.ok, false);
    assert.equal(travGuard.status, "BLOCKED");

    if (symlinkCreated) {
      const symGuard = evaluateGuard(root, { packetPath: "linked-pkt.json" });
      assert.equal(symGuard.ok, false);
      assert.equal(symGuard.status, "BLOCKED");

      const mcpSym = handleJsonRpcMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "ske_guard_check", arguments: { packetPath: "linked-pkt.json" } },
      }, root);
      assert.ok(mcpSym.error, "MCP ske_guard_check must reject symlink packetPath");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("BUG-13: preflight returns BLOCKED when .handoff/DISCOVERY.md is a directory", () => {
  const root = makeTempDir("ske-pr1-pre-");
  try {
    mkdirSync(join(root, ".handoff", "DISCOVERY.md"), { recursive: true });
    const res = evaluatePreflight(root);
    assert.equal(res.status, "BLOCKED");
    assert.equal(res.ok, false);
    assert.equal(res.exitCode, 1);
    assert.match(res.warnings[0], /not a regular file/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("DC-03: scanner preserves C/C++ systemImports on module fact", () => {
  const root = makeTempDir("ske-pr1-cpp-");
  try {
    const rel = "src/node.cpp";
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(
      join(root, rel),
      '#include <memory>\n#include "local.hpp"\nint step(int x) { return x; }\n',
      "utf8",
    );
    const facts = scanFile(root, rel, { commit: null, extractedAt: "2026-12-29T00:00:00.000Z" });
    const modFact = facts.find((f) => f.type === "module" && f.id === `module:${rel}`);
    assert.ok(modFact, "expected module fact for C++ source file");
    assert.deepEqual(modFact.value.systemImports, ["memory"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
