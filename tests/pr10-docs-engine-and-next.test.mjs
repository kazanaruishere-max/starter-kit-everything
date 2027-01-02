import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

function runGit(args, cwd) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

function initGitRepoWithCommit(dir) {
  assert.equal(runGit(["init", "-b", "main"], dir).status, 0);
  assert.equal(runGit(["config", "user.email", "test@example.com"], dir).status, 0);
  assert.equal(runGit(["config", "user.name", "Test User"], dir).status, 0);
  writeFileSync(join(dir, ".keep"), "ok\n", "utf8");
  assert.equal(runGit(["add", ".keep"], dir).status, 0);
  assert.equal(runGit(["commit", "-m", "chore: baseline"], dir).status, 0);
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "ske-pr10-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function approxTokens(text) {
  return Math.round(text.length / 4);
}

function writeTailoredDoc(dir, relPath, body) {
  const full = join(dir, ...relPath.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, body, "utf8");
}

test("PR-10.1: ske init stays clean and does not copy raw project-doc templates", () => {
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    const res = runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(existsSync(join(dir, "docs/PRD.md")), false);
    assert.equal(existsSync(join(dir, "docs/ARCHITECTURE.md")), false);
    assert.equal(existsSync(join(dir, "docs/SECURITY.md")), false);
    assert.equal(existsSync(join(dir, "docs/API_SPEC.md")), false);
    assert.equal(existsSync(join(dir, "docs/DATA_MODEL.md")), false);
    assert.equal(existsSync(join(dir, "docs/DESIGN_SYSTEM.md")), false);
    assert.equal(existsSync(join(dir, "docs/OPERATIONS.md")), false);
  });
});

test("PR-10.2: ske docs init creates 4 core docs, respects --with, avoids exclude, rejects invalid --with", () => {
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);

    const bad = runSke(["docs", "init", dir, "--with", "invalid-doc"], dir);
    assert.equal(bad.status, 2);

    const initDocs = runSke(["docs", "init", dir, "--with", "api,design-system"], dir);
    assert.equal(initDocs.status, 0, initDocs.stderr || initDocs.stdout);

    for (const rel of [
      "README.md",
      "docs/PRD.md",
      "docs/ARCHITECTURE.md",
      "docs/SECURITY.md",
      "docs/API_SPEC.md",
      "docs/DESIGN_SYSTEM.md",
    ]) {
      assert.equal(existsSync(join(dir, ...rel.split("/"))), true, `expected ${rel}`);
    }
    assert.equal(existsSync(join(dir, "docs/DATA_MODEL.md")), false);
    assert.equal(existsSync(join(dir, "docs/OPERATIONS.md")), false);

    const excludeText = readFileSync(join(dir, ".git/info/exclude"), "utf8");
    for (const rel of ["README.md", "docs/PRD.md", "docs/ARCHITECTURE.md", "docs/SECURITY.md", "docs/API_SPEC.md", "docs/DESIGN_SYSTEM.md"]) {
      assert.equal(excludeText.includes(rel), false, `${rel} must NOT be in .git/info/exclude`);
    }

    // Without --force, existing user edits are preserved.
    writeFileSync(join(dir, "docs/PRD.md"), "---\nstatus: APPROVED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Real PRD\n", "utf8");
    assert.equal(runSke(["docs", "init", dir], dir).status, 0);
    assert.match(readFileSync(join(dir, "docs/PRD.md"), "utf8"), /# Real PRD/);
  });
});

test("PR-10.3: ske docs check enforces placeholders, DRAFT status, Mermaid diagram, and passes when tailored", () => {
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);
    assert.equal(runSke(["docs", "init", dir], dir).status, 0);

    // Raw templates must fail docs check.
    const failRaw = runSke(["docs", "check", dir, "--json"], dir);
    assert.equal(failRaw.status, 1);
    const failPayload = JSON.parse(failRaw.stdout);
    assert.equal(failPayload.ok, false);
    assert.ok(failPayload.summary.remainingPlaceholders > 0);
    assert.equal(failPayload.summary.draftCount, 4);

    // Tailor all 4 core docs, intentionally omitting mermaid in ARCHITECTURE.md first.
    writeTailoredDoc(dir, "README.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Demo App\n\nRuns locally.\n");
    writeTailoredDoc(dir, "docs/PRD.md", "---\nstatus: APPROVED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# PRD\n\nSimple tracker.\n");
    writeTailoredDoc(dir, "docs/ARCHITECTURE.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Architecture\n\nNo diagram yet.\n");
    writeTailoredDoc(dir, "docs/SECURITY.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Security\n\nLocal-only app.\n");

    const failMermaid = runSke(["docs", "check", dir, "--json"], dir);
    assert.equal(failMermaid.status, 1);
    assert.deepEqual(JSON.parse(failMermaid.stdout).missingMermaid, ["docs/ARCHITECTURE.md"]);

    // Add factual Mermaid block -> passes exit 0.
    writeTailoredDoc(
      dir,
      "docs/ARCHITECTURE.md",
      "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Architecture\n\n```mermaid\nflowchart LR\n  User --> App\n```\n",
    );
    const pass = runSke(["docs", "check", dir, "--json"], dir);
    assert.equal(pass.status, 0, pass.stdout);
    assert.equal(JSON.parse(pass.stdout).ok, true);
  });
});

test("PR-10.4: ske check on steered: true project fails when docs are missing or untailored", () => {
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);

    // Flip steered: true and provide a stack ADR so only docs-engine fails.
    const cfgPath = join(dir, "ske.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.steered = true;
    cfg.preset = "frontend-web";
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    writeTailoredDoc(dir, "docs/adr/ADR-002-stack-web.md", "# Stack ADR\n");

    const failMissing = runSke(["check", dir, "--mode", "project"], dir);
    assert.equal(failMissing.status, 1);
    assert.match(failMissing.stdout, /Missing required core doc 'docs\/PRD\.md'/);

    // Now tailor all 4 core docs -> ske check passes.
    writeTailoredDoc(dir, "README.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# App\n");
    writeTailoredDoc(dir, "docs/PRD.md", "---\nstatus: APPROVED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# PRD\n");
    writeTailoredDoc(dir, "docs/ARCHITECTURE.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n```mermaid\nflowchart LR\n  A --> B\n```\n");
    writeTailoredDoc(dir, "docs/SECURITY.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Security\n");

    const pass = runSke(["check", dir, "--mode", "project"], dir);
    assert.equal(pass.status, 0, pass.stdout);
  });
});

test("PR-10.5: ske next --json reports accurate phases across 4+ repo states", () => {
  // (a) Non-git folder -> GIT_SETUP
  withTempDir((dir) => {
    const res = runSke(["next", dir, "--json"], dir);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.phase, "GIT_SETUP");
    assert.ok(data.agentCommands.includes("git init"));
  });

  // (b) DISCOVERY HIGH open -> DISCOVERY (enforced on strict tier)
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "strict"], dir).status, 0);
    writeTailoredDoc(
      dir,
      ".handoff/DISCOVERY.md",
      "# Discovery\n\n| ID | Impact | Question | Default | Status | Decision |\n| --- | --- | --- | --- | --- | --- |\n| D-001 | HIGH | Choose database | SQLite | open | TBD |\n",
    );
    const res = runSke(["next", dir, "--json"], dir);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.phase, "DISCOVERY");
    assert.ok(data.blockers.some((b) => b.includes("D-001")));
  });

  // (c) steered: true but docs missing -> PLAN_AND_DOCS; after init -> DOCS_TAILORING (enforced on strict tier)
  withTempDir((dir) => {
    initGitRepoWithCommit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--tier", "strict"], dir).status, 0);
    writeTailoredDoc(
      dir,
      ".handoff/DISCOVERY.md",
      "# Discovery\n\n| ID | Impact | Question | Default | Status | Decision |\n| --- | --- | --- | --- | --- | --- |\n| D-001 | HIGH | Choose database | SQLite | answered | SQLite |\n",
    );
    const cfgPath = join(dir, "ske.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.steered = true;
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

    const missingRes = JSON.parse(runSke(["next", dir, "--json"], dir).stdout);
    assert.equal(missingRes.phase, "PLAN_AND_DOCS");
    assert.ok(missingRes.agentCommands.includes("ske docs init"));

    assert.equal(runSke(["docs", "init", dir], dir).status, 0);
    const tailorRes = JSON.parse(runSke(["next", dir, "--json"], dir).stdout);
    assert.equal(tailorRes.phase, "DOCS_TAILORING");
    assert.ok(tailorRes.agentCommands.includes("ske docs check"));

    // (d) Docs tailored & active task present -> READY_TO_BUILD; without TBD-VERIFY -> READY_FOR_RELEASE
    writeTailoredDoc(dir, "README.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# App\n");
    writeTailoredDoc(dir, "docs/PRD.md", "---\nstatus: APPROVED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# PRD\n");
    writeTailoredDoc(dir, "docs/ARCHITECTURE.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n```mermaid\nflowchart LR\n  A --> B\n```\n");
    writeTailoredDoc(dir, "docs/SECURITY.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n\n# Security\n");
    writeTailoredDoc(dir, ".handoff/STATE.md", "# State\n- Active task: TASK-001\n");

    const buildRes = JSON.parse(runSke(["next", dir, "--json"], dir).stdout);
    assert.equal(buildRes.phase, "READY_TO_BUILD");

    writeTailoredDoc(dir, ".handoff/STATE.md", "# State\n- Active task: none\n");
    writeTailoredDoc(dir, "VERIFY.md", "# Verify\n- `npm test`\n");
    const releaseRes = JSON.parse(runSke(["next", dir, "--json"], dir).stdout);
    assert.equal(releaseRes.phase, "READY_FOR_RELEASE");
  });
});

test("PR-10.6: core-instructions and rendered adapters mention ske next/docs within <= 2000 tokens", () => {
  const core = readFileSync(join(REPO_ROOT, "templates/core-instructions.json"), "utf8");
  const agents = readFileSync(join(REPO_ROOT, "AGENTS.md"), "utf8");
  const gemini = readFileSync(join(REPO_ROOT, "GEMINI.md"), "utf8");
  const claude = readFileSync(join(REPO_ROOT, "CLAUDE.md"), "utf8");
  const state = readFileSync(join(REPO_ROOT, ".handoff/STATE.md"), "utf8");

  for (const [name, text] of [["core-instructions.json", core], ["AGENTS.md", agents]]) {
    assert.match(text, /ske next/, `${name} must reference ske next`);
    assert.match(text, /ske docs/, `${name} must reference ske docs`);
  }
  for (const [name, text] of [["GEMINI.md", gemini], ["CLAUDE.md", claude]]) {
    assert.match(text, /AGENTS\.md/, `${name} must point to AGENTS.md`);
  }
  const total = approxTokens(agents) + approxTokens(gemini) + approxTokens(claude) + approxTokens(state);
  assert.ok(total <= 2000, `Always-loaded tokens exceeded 2000: ~${total}`);
});

test("PR-10.7: npm pack --dry-run includes docs-engine, next, and all 8 project-doc templates", () => {
  const res = spawnSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const parsed = JSON.parse(res.stdout);
  const files = new Set((parsed[0]?.files ?? []).map((f) => f.path.replace(/\\/g, "/")));
  for (const req of [
    "scripts/docs-engine.mjs",
    "scripts/next.mjs",
    "templates/project-docs/README.md",
    "templates/project-docs/PRD.md",
    "templates/project-docs/ARCHITECTURE.md",
    "templates/project-docs/SECURITY.md",
    "templates/project-docs/API_SPEC.md",
    "templates/project-docs/DATA_MODEL.md",
    "templates/project-docs/DESIGN_SYSTEM.md",
    "templates/project-docs/OPERATIONS.md",
  ]) {
    assert.ok(files.has(req), `tarball missing ${req}`);
  }
});
