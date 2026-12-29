import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditProject } from "../scripts/intel/audit.mjs";
import { loadCoreInstructions, renderTarget } from "../scripts/adapters/renderer.mjs";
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

test("PR-5.1: ske init --mode local output has no internal audit codes and all mandatory refs exist", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-pr5-init-"));
  try {
    initGitRepo(dir);
    const res = runSke(["init", dir, "--profile", "standard", "--mode", "local", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);

    const filesToCheck = ["AGENTS.md", "GEMINI.md", ".handoff/STATE.md", ".handoff/DISCOVERY.md"];
    for (const rel of filesToCheck) {
      const content = readFileSync(join(dir, rel), "utf8");
      assert.doesNotMatch(content, /\b(?:UX-0[1-4]|BUG-0\d|DR-0\d)\b/, `${rel} leaked internal audit code`);
    }

    // ADR stack template must be copied and excluded in local mode
    assert.ok(existsSync(join(dir, "docs/project/adr-stack-template.md")));
    const excl = resolveGitExcludePath(dir);
    assert.equal(excl.ok, true);
    const exclText = readFileSync(excl.excludePath, "utf8");
    assert.match(exclText, /^docs\/project\/adr-stack-template\.md$/m);

    // No mandatory reference to non-copied SKE internal files in AGENTS.md / GEMINI.md
    const agentsText = readFileSync(join(dir, "AGENTS.md"), "utf8");
    assert.doesNotMatch(agentsText, /\.agents\/skills\/steer\/SKILL\.md/);
    assert.doesNotMatch(agentsText, /docs\/presets\/README\.md/);
    assert.doesNotMatch(agentsText, /docs\/project\/invariant-cheatsheet\.md/);
    assert.match(agentsText, /docs\/project\/adr-stack-template\.md/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PR-5.2: core instructions include A/B/C options, anti-YOLO, runtime limit, full-check rule, and budget <= 2000", () => {
  const instr = loadCoreInstructions(REPO_ROOT);
  const agents = renderTarget("agents-core", instr, { adapterId: "agents-core" });
  const gemini = renderTarget("gemini-pointer", instr, { adapterId: "gemini-antigravity" });
  const claude = renderTarget("claude-pointer", instr, { adapterId: "claude-code" });

  assert.match(agents, /A \/ B \/ C/);
  assert.match(agents, /YOLO/i);
  assert.match(agents, /Never add `--approve-tier-c` yourself/i);
  assert.match(agents, /cannot forcibly lock auto-approve settings/i);
  assert.match(agents, /before marking a `TaskPacket` as `verified`/i);
  assert.match(gemini, /--approve-tier-c/);
  assert.match(claude, /--approve-tier-c/);

  const checkRes = runSke(["check"]);
  assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
  const totalMatch = checkRes.stdout.match(/budget: total ~(\d+) \/ (\d+) tokens/);
  assert.ok(totalMatch, "expected total token budget line in ske check output");
  assert.ok(Number(totalMatch[1]) <= 2000, `always-loaded tokens ${totalMatch[1]} > 2000`);
});

test("PR-5.3: ske check shows clear ADR hint when steered: true; ske init hints baseCommit on unborn git repo", () => {
  const unbornDir = mkdtempSync(join(tmpdir(), "ske-pr5-unborn-"));
  try {
    git(unbornDir, ["init", "-b", "main"]);
    const initRes = runSke(["init", unbornDir, "--profile", "standard", "--mode", "local"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    assert.match(initRes.stdout, /HINT:.*baseline commit.*baseCommit/i);

    // Enable steered: true without creating docs/adr/*-stack-*.md
    const cfgPath = join(unbornDir, "ske.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.steered = true;
    cfg.preset = "custom";
    writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

    const checkRes = runSke(["check", unbornDir, "--mode", "project"]);
    assert.equal(checkRes.status, 1);
    const out = checkRes.stdout + checkRes.stderr;
    assert.match(out, /docs\/adr\/ADR-<NNN>-stack-<slug>\.md/);
    assert.match(out, /docs\/project\/adr-stack-template\.md/);
  } finally {
    rmSync(unbornDir, { recursive: true, force: true });
  }
});

test("PR-5.4: ske guard --approve-tier-c supports --approval-note, prints reminder, and still blocks Tier D and allowedPaths", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-pr5-guard-"));
  try {
    initGitRepo(dir);
    git(dir, ["checkout", "-b", "feat/pr5-test"]);
    const baseCommit = git(dir, ["rev-parse", "HEAD"]);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "tmp-pkg", version: "1.0.0" }, null, 2), "utf8");

    const packet = {
      id: "TASK-PR5-001",
      objective: "Update package.json with explicit human approval",
      baseCommit,
      status: "in_progress",
      dependencies: [],
      allowedPaths: ["package.json", "packet.json"],
      forbiddenPaths: [],
      riskTier: "B",
      acceptanceCriteria: ["package.json updated"],
      verificationCommands: ["node -e 'process.exit(0)'"],
    };
    const packetPath = join(dir, "packet.json");
    writeFileSync(packetPath, JSON.stringify(packet, null, 2), "utf8");

    // 1. Empty --approval-note fails fast
    const badNote = runSke(["guard", "--root", dir, "--packet", packetPath, "--approve-tier-c", "--approval-note"]);
    assert.equal(badNote.status, 2);

    // 2. --approve-tier-c with --approval-note passes (JSON + text reminder)
    const okJson = runSke(["guard", "--root", dir, "--packet", packetPath, "--approve-tier-c", "--approval-note", "approved by human in PR", "--json"]);
    assert.equal(okJson.status, 0, okJson.stderr || okJson.stdout);
    const parsed = JSON.parse(okJson.stdout);
    assert.equal(parsed.tierCApproved, true);
    assert.equal(parsed.approvalNote, "approved by human in PR");

    const okText = runSke(["guard", "--root", dir, "--packet", packetPath, "--approve-tier-c", "--approval-note", "human ok"]);
    assert.equal(okText.status, 0, okText.stderr || okText.stdout);
    assert.match(okText.stdout, /REMINDER:.*--approve-tier-c.*explicit human approval/i);
    assert.match(okText.stdout, /approvalNote=human ok/);

    // 3. Outside allowedPaths still BLOCKED even with --approve-tier-c
    writeFileSync(join(dir, "extra.js"), "export const x = 1;\n", "utf8");
    const outsideRes = runSke(["guard", "--root", dir, "--packet", packetPath, "--approve-tier-c", "--json"]);
    assert.equal(outsideRes.status, 1);
    const outsideParsed = JSON.parse(outsideRes.stdout);
    assert.ok(outsideParsed.violations.some((v) => v.reason === "outside_allowed_paths" && v.file === "extra.js"));
    rmSync(join(dir, "extra.js"), { force: true });

    // 4. Tier D (.env.production) still BLOCKED even with --approve-tier-c
    writeFileSync(join(dir, ".env.production"), "API_KEY=dummy\n", "utf8");
    const tierDRes = runSke(["guard", "--root", dir, "--packet", packetPath, "--approve-tier-c", "--json"]);
    assert.equal(tierDRes.status, 1);
    const tierDParsed = JSON.parse(tierDRes.stdout);
    assert.equal(tierDParsed.effectiveRiskTier, "D");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PR-5.5: ske audit excludes .astro-imported modules and package.json script/entry refs while keeping real orphans", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-pr5-astro-"));
  try {
    mkdirSync(join(dir, "src/pages"), { recursive: true });
    mkdirSync(join(dir, "src/data"), { recursive: true });
    mkdirSync(join(dir, "src/components"), { recursive: true });
    mkdirSync(join(dir, "scripts"), { recursive: true });

    writeFileSync(join(dir, "package.json"), JSON.stringify({
      name: "astro-fixture",
      type: "module",
      module: "./src/data/pkg-entry.ts",
      scripts: {
        smoke: "node scripts/smoke-check.mjs",
        helper: "node ./scripts/helper-run.mjs --flag",
      },
    }, null, 2), "utf8");

    writeFileSync(join(dir, "src/data/site.ts"), "export const SITE_TITLE = 'SKE Docs';\n", "utf8");
    writeFileSync(join(dir, "src/data/dynamic.ts"), "export const load = () => 'ok';\n", "utf8");
    writeFileSync(join(dir, "src/data/pkg-entry.ts"), "export const entry = true;\n", "utf8");
    writeFileSync(join(dir, "src/components/Card.astro"), "---\nconst label = 'card';\n---\n<div>{label}</div>\n", "utf8");
    writeFileSync(join(dir, "src/pages/index.astro"), [
      "---",
      "import { SITE_TITLE } from '../data/site';",
      "import Card from '../components/Card.astro';",
      "---",
      "<html><body><h1>{SITE_TITLE}</h1><Card /></body></html>",
      "<script>",
      "const mod = await import('../data/dynamic');",
      "console.log(mod);",
      "</script>",
    ].join("\n"), "utf8");
    writeFileSync(join(dir, "scripts/smoke-check.mjs"), "console.log('smoke ok');\n", "utf8");
    writeFileSync(join(dir, "scripts/helper-run.mjs"), "console.log('helper ok');\n", "utf8");
    writeFileSync(join(dir, "src/data/truly-unused.ts"), "export const dead = 42;\n", "utf8");

    const audit = auditProject(dir);
    assert.equal(audit.ok, true);
    const orphanFiles = audit.orphanCandidates.map((c) => c.file);

    assert.equal(orphanFiles.includes("src/data/site.ts"), false, "site.ts imported by .astro must not be orphan");
    assert.equal(orphanFiles.includes("src/data/dynamic.ts"), false, "dynamic.ts imported dynamically in .astro <script> must not be orphan");
    assert.equal(orphanFiles.includes("src/components/Card.astro"), false, "Card.astro imported by index.astro must not be orphan");
    assert.equal(orphanFiles.includes("scripts/smoke-check.mjs"), false, "smoke-check.mjs referenced in package.json scripts must not be orphan");
    assert.equal(orphanFiles.includes("scripts/helper-run.mjs"), false, "helper-run.mjs referenced in package.json scripts must not be orphan");
    assert.equal(orphanFiles.includes("src/data/pkg-entry.ts"), false, "pkg-entry.ts referenced in package.json module must not be orphan");
    assert.equal(orphanFiles.includes("src/data/truly-unused.ts"), true, "truly-unused.ts must still be flagged as orphan candidate");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
