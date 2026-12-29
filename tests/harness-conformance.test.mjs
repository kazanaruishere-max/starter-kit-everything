// IMPORTANT: This test suite performs deterministic STRUCTURAL / CONTRACT conformance checks only.
// It does NOT execute any live AI harness (OpenCode, Claude Code, Codex CLI, Antigravity, or omp).
// Live cross-harness execution remains UNVERIFIED until run manually per harness.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("harness conformance: documented harnesses and JSON adapter configs are valid and consistent", () => {
  const harnessesDoc = readFileSync(join(REPO_ROOT, "docs/harnesses.md"), "utf8");
  const matrixDoc = readFileSync(join(REPO_ROOT, "docs/harnesses/capability-matrix.md"), "utf8");

  for (const name of ["OpenCode", "Claude Code", "Codex CLI", "Antigravity", "omp", "Generic"]) {
    assert.ok(harnessesDoc.includes(`**${name}**`), `docs/harnesses.md must document ${name}`);
  }

  // Validate JSON configs
  const opencodeCfg = JSON.parse(readFileSync(join(REPO_ROOT, "opencode.json"), "utf8"));
  const claudeSettings = JSON.parse(readFileSync(join(REPO_ROOT, ".claude/settings.json"), "utf8"));
  const generatedManifest = JSON.parse(readFileSync(join(REPO_ROOT, ".claude/skills/.ske-generated.json"), "utf8"));
  const mcpExample = JSON.parse(readFileSync(join(REPO_ROOT, "mcp.example.json"), "utf8"));

  // Universal entry & OpenCode instructions point to existing files
  assert.ok(existsSync(join(REPO_ROOT, "AGENTS.md")));
  assert.ok(existsSync(join(REPO_ROOT, "GEMINI.md")));
  assert.ok(existsSync(join(REPO_ROOT, "CLAUDE.md")));
  const geminiMd = readFileSync(join(REPO_ROOT, "GEMINI.md"), "utf8");
  assert.match(geminiMd, /AGENTS\.md/, "GEMINI.md must point to AGENTS.md");
  assert.ok(geminiMd.trimEnd().split(/\r?\n/).length <= 20, "GEMINI.md must be <= 20 lines");
  const claudeMd = readFileSync(join(REPO_ROOT, "CLAUDE.md"), "utf8");
  assert.match(claudeMd, /AGENTS\.md/, "CLAUDE.md must point to AGENTS.md");
  assert.ok(claudeMd.trimEnd().split(/\r?\n/).length <= 20, "CLAUDE.md must be <= 20 lines");
  for (const instr of opencodeCfg.instructions ?? []) {
    assert.ok(existsSync(join(REPO_ROOT, instr)), `opencode.json instruction missing: ${instr}`);
  }

  // OpenCode commands and default_agent resolve to real files
  assert.ok(existsSync(join(REPO_ROOT, `.opencode/agents/${opencodeCfg.default_agent}.md`)));
  for (const [cmdName, cmd] of Object.entries(opencodeCfg.command ?? {})) {
    for (const m of String(cmd.template ?? "").matchAll(/\{file:([^}]+)\}/g)) {
      assert.ok(existsSync(join(REPO_ROOT, m[1])), `opencode.json command '${cmdName}' missing template ${m[1]}`);
    }
    if (cmd.agent) {
      assert.ok(existsSync(join(REPO_ROOT, `.opencode/agents/${cmd.agent}.md`)), `opencode.json command '${cmdName}' missing agent ${cmd.agent}`);
    }
  }

  // Canonical skills match generated .claude/skills manifest
  const canonicalSkills = readdirSync(join(REPO_ROOT, ".agents/skills"), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
  assert.ok(canonicalSkills.length > 0, "expected canonical skills under .agents/skills/");
  for (const skill of canonicalSkills) {
    assert.ok(existsSync(join(REPO_ROOT, `.agents/skills/${skill}/SKILL.md`)), `missing canonical SKILL.md for ${skill}`);
    const rel = `${skill}/SKILL.md`;
    assert.ok(rel in generatedManifest.files, `missing ${rel} in .claude/skills/.ske-generated.json`);
    assert.ok(existsSync(join(REPO_ROOT, `.claude/skills/${rel}`)), `missing generated .claude/skills/${rel}`);
  }

  // Permission posture matches docs/harnesses.md & capability-matrix.md (no unshipped claims)
  assert.ok(opencodeCfg.permission?.edit && opencodeCfg.permission?.bash, "OpenCode deny rules must exist");
  assert.ok(Array.isArray(claudeSettings.permissions?.deny) && claudeSettings.permissions.deny.length > 0, "Claude Code deny rules must exist");
  assert.equal(existsSync(join(REPO_ROOT, ".codex/config.toml")), false, "Codex config.toml must stay unshipped (marked UNVERIFIED)");
  assert.match(harnessesDoc, /Codex CLI \| \*\*UNVERIFIED \(not shipped\)\*\*/);
  assert.match(harnessesDoc, /Antigravity \| \*\*UNVERIFIED \(not shipped\)\*\*/);
  assert.match(harnessesDoc, /omp \| \*\*UNVERIFIED \(not shipped\)\*\*/);

  // MCP template must stay inert/disabled as documented
  assert.equal(mcpExample.mcpServers?.context7?.disabled, true);
  assert.match(matrixDoc, /mcp\.example\.json/);
  assert.match(matrixDoc, /`hooks` & `lifecycleEvents`:\*\* `unverified` across all 4 harnesses/);
});

test("harness conformance: universal fallback works in initialized project without any native harness config", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-fallback-"));
  try {
    const initRes = runSke(["init", root, "--preset", "standard"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    // Ensure no native harness configs are assumed/required in the starter project.
    assert.equal(existsSync(join(root, "opencode.json")), false);
    assert.equal(existsSync(join(root, ".claude/settings.json")), false);
    assert.equal(existsSync(join(root, ".codex/config.toml")), false);
    assert.equal(existsSync(join(root, "AGENTS.md")), true);
    assert.equal(existsSync(join(root, "GEMINI.md")), true);

    const checkRes = runSke(["check", root]);
    assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);
    assert.match(checkRes.stdout, /mode=project/);

    const secRes = runSke(["secret-scan", "--root", root, "--json"]);
    assert.equal(secRes.status, 0, secRes.stderr || secRes.stdout);

    const auditRes = runSke(["audit", root, "--json"]);
    assert.equal(auditRes.status, 0, auditRes.stderr || auditRes.stdout);

    const scanRes = runSke(["scan", root, "--json"]);
    assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);

    const releaseRes = runSke(["release-prep", "--root", root, "--tag", "v0.1.0-fallback"]);
    assert.equal(releaseRes.status, 0, releaseRes.stderr || releaseRes.stdout);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
