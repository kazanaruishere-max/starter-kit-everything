import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAdapterManifests, validateAdapterManifest } from "../scripts/adapters/manifest.mjs";
import { hasManualEdit, loadCoreInstructions, renderAllAdapterTargets, renderTarget } from "../scripts/adapters/renderer.mjs";
import { resolveGitExcludePath } from "../scripts/exclude.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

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

function initGitRepo(dir) {
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.name", "SKE Test"]);
  git(dir, ["config", "user.email", "ske@example.com"]);
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n", "utf8");
  writeFileSync(join(dir, "index.js"), "console.log('ok');\n", "utf8");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "chore: init"]);
}

test("adapter contract v1: validates built-in manifests and rejects invalid kind or missing fields", () => {
  const loaded = loadAdapterManifests(REPO_ROOT);
  assert.equal(loaded.ok, true, loaded.errors.join("; "));
  assert.ok(loaded.manifests.length >= 3);
  const ids = loaded.manifests.map((m) => m.manifest.id).sort();
  assert.deepEqual(ids, ["agents-core", "claude-code", "gemini-antigravity"]);

  // Valid extension slots for future P1 packs (skill-pack, project-profile)
  const skillPack = {
    contractVersion: 1,
    id: "example-skill-pack",
    kind: "skill-pack",
    targetFiles: [{ path: ".agents/skills/example/SKILL.md", role: "skills-copy", maxLines: 200, renderer: "passthrough", templateRef: "templates/core-instructions.json" }],
    capabilities: { entryFile: null, skillsDir: ".agents/skills", nativePermissions: false, mcpConfig: null },
    lifecycle: { ownership: "ske-managed", syncStrategy: "copy-verified", excludeInLocalMode: false },
    extensions: { requiresCoreVersion: ">=0.2.0", externalRefs: [] },
  };
  assert.deepEqual(validateAdapterManifest(skillPack, REPO_ROOT), []);

  // Reject unknown kind
  const badKind = { ...skillPack, kind: "unknown-kind" };
  const badKindErrs = validateAdapterManifest(badKind, REPO_ROOT);
  assert.ok(badKindErrs.some((e) => e.includes("kind")));

  // Reject missing required field
  const { lifecycle: _drop, ...missingLifecycle } = skillPack;
  const missingErrs = validateAdapterManifest(missingLifecycle, REPO_ROOT);
  assert.ok(missingErrs.some((e) => e.includes("lifecycle")));

  // Reject wrong contractVersion
  const badVersion = { ...skillPack, contractVersion: 2 };
  assert.ok(validateAdapterManifest(badVersion, REPO_ROOT).some((e) => e.includes("contractVersion")));
});

test("adapter renderer: deterministic output, line budgets, and total always-loaded token budget <= 2000", () => {
  const instr = loadCoreInstructions(REPO_ROOT);
  const agents1 = renderTarget("agents-core", instr, { adapterId: "agents-core" });
  const agents2 = renderTarget("agents-core", instr, { adapterId: "agents-core" });
  assert.equal(agents1, agents2);
  assert.doesNotMatch(agents1, /\bUX-0[1-4]\b/);
  assert.match(agents1, /A \/ B \/ C/);
  assert.match(agents1, /--approve-tier-c/);
  assert.match(agents1, /ske preflight/);

  const rendered = renderAllAdapterTargets(REPO_ROOT);
  assert.equal(rendered.ok, true, rendered.errors.join("; "));
  const byPath = new Map(rendered.targets.map((t) => [t.path, t]));
  assert.ok(byPath.has("AGENTS.md"));
  assert.ok(byPath.has("GEMINI.md"));
  assert.ok(byPath.has("CLAUDE.md"));
  assert.ok(byPath.get("GEMINI.md").lineCount <= 20, `GEMINI.md exceeded 20 lines (${byPath.get("GEMINI.md").lineCount})`);
  assert.ok(byPath.get("CLAUDE.md").lineCount <= 20, `CLAUDE.md exceeded 20 lines (${byPath.get("CLAUDE.md").lineCount})`);

  // Ensure repo files match rendered output deterministically
  for (const [rel, t] of byPath.entries()) {
    const actual = readFileSync(join(REPO_ROOT, rel), "utf8").replace(/\r\n/g, "\n");
    assert.equal(actual, t.content.replace(/\r\n/g, "\n"), `${rel} drifted from rendered template`);
  }

  // Verify always-loaded token budget via ske check
  const checkRes = runSke(["check"]);
  assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
  assert.match(checkRes.stdout, /budget: GEMINI\.md /);
  assert.match(checkRes.stdout, /budget: CLAUDE\.md /);
  const totalMatch = checkRes.stdout.match(/budget: total ~(\d+) \/ (\d+) tokens/);
  assert.ok(totalMatch, "expected total token budget line in ske check output");
  assert.ok(Number(totalMatch[1]) <= 2000, `always-loaded tokens ${totalMatch[1]} > 2000`);
});

test("init --mode local excludes GEMINI.md and records it in manifest; --mode team keeps it shareable", () => {
  const localDir = mkdtempSync(join(tmpdir(), "ske-pr3-local-"));
  const teamDir = mkdtempSync(join(tmpdir(), "ske-pr3-team-"));
  try {
    initGitRepo(localDir);
    const localInit = runSke(["init", localDir, "--preset", "standard", "--mode", "local", "--json"]);
    assert.equal(localInit.status, 0, localInit.stderr || localInit.stdout);
    assert.ok(existsSync(join(localDir, "GEMINI.md")));
    const excl = resolveGitExcludePath(localDir);
    assert.equal(excl.ok, true);
    const exclText = readFileSync(excl.excludePath, "utf8");
    assert.match(exclText, /^GEMINI\.md$/m, "GEMINI.md must be in .git/info/exclude in local mode");
    const localManifest = JSON.parse(readFileSync(join(localDir, ".ske/state/managed-manifest.json"), "utf8"));
    assert.ok("GEMINI.md" in localManifest.files, "GEMINI.md must be tracked in managed-manifest.json");

    initGitRepo(teamDir);
    const teamInit = runSke(["init", teamDir, "--preset", "standard", "--mode", "team", "--json"]);
    assert.equal(teamInit.status, 0, teamInit.stderr || teamInit.stdout);
    assert.ok(existsSync(join(teamDir, "GEMINI.md")));
    const teamGitignore = readFileSync(join(teamDir, ".gitignore"), "utf8");
    assert.doesNotMatch(teamGitignore, /GEMINI\.md/, "GEMINI.md must stay shareable in team mode");
    const teamManifest = JSON.parse(readFileSync(join(teamDir, ".ske/state/managed-manifest.json"), "utf8"));
    assert.ok("GEMINI.md" in teamManifest.files, "GEMINI.md must be tracked in managed-manifest.json (team mode)");
  } finally {
    rmSync(localDir, { recursive: true, force: true });
    rmSync(teamDir, { recursive: true, force: true });
  }
});

test("ske sync --dry-run does not write; sync protects manual edits unless --force", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-pr3-sync-"));
  try {
    cpSync(join(REPO_ROOT, "templates"), join(dir, "templates"), { recursive: true });
    cpSync(join(REPO_ROOT, "scripts/adapters"), join(dir, "scripts/adapters"), { recursive: true });
    cpSync(join(REPO_ROOT, "docs/schemas"), join(dir, "docs/schemas"), { recursive: true });
    cpSync(join(REPO_ROOT, ".agents/skills"), join(dir, ".agents/skills"), { recursive: true });

    // 1. dry-run must not write files
    const dryRes = runSke(["sync", dir, "--dry-run"]);
    assert.equal(dryRes.status, 0, dryRes.stdout + dryRes.stderr);
    assert.equal(existsSync(join(dir, "GEMINI.md")), false);
    assert.match(dryRes.stdout, /written=3/);

    // 2. normal sync writes all 3 adapter targets
    const syncRes = runSke(["sync", dir]);
    assert.equal(syncRes.status, 0, syncRes.stdout + syncRes.stderr);
    assert.equal(existsSync(join(dir, "GEMINI.md")), true);
    const originalGemini = readFileSync(join(dir, "GEMINI.md"), "utf8");

    // 3. manual edit triggers CONFLICT and is NOT overwritten without --force
    const manualContent = `${originalGemini}\n# Local manual note\n`;
    assert.equal(hasManualEdit(manualContent, originalGemini), true);
    writeFileSync(join(dir, "GEMINI.md"), manualContent, "utf8");

    const conflictRes = runSke(["sync", dir]);
    assert.equal(conflictRes.status, 1, "expected conflict exit code 1");
    assert.match(conflictRes.stderr, /CONFLICT.*GEMINI\.md/);
    assert.equal(readFileSync(join(dir, "GEMINI.md"), "utf8"), manualContent);

    // 4. --force overwrites manual edit back to canonical generated content
    const forceRes = runSke(["sync", dir, "--force"]);
    assert.equal(forceRes.status, 0, forceRes.stdout + forceRes.stderr);
    assert.equal(readFileSync(join(dir, "GEMINI.md"), "utf8").replace(/\r\n/g, "\n"), originalGemini.replace(/\r\n/g, "\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
