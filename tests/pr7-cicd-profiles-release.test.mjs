import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  EXTENSIONS_STATE_REL,
  loadProjectProfileCatalog,
  validateProjectProfileCatalog,
} from "../scripts/extensions.mjs";
import {
  SKE_CD_WORKFLOW_REL,
  SKE_CI_WORKFLOW_REL,
  validateCiTemplates,
} from "../scripts/ci-templates.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    shell: false,
  });
}

function makeTempDir(prefix = "ske-pr7-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function gitInit(dir) {
  const init = spawnSync("git", ["init", "-b", "main", "-q"], { cwd: dir, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: dir });
}

test("all project-profile manifests, templates, provenance, and CI templates are valid", () => {
  const validation = validateProjectProfileCatalog(REPO_ROOT);
  assert.equal(validation.ok, true, validation.errors.join("\n"));
  assert.equal(validation.count, 16);

  const cat = loadProjectProfileCatalog(REPO_ROOT);
  assert.equal(cat.ok, true);
  assert.deepEqual(
    cat.profiles.map((p) => p.id).sort(),
    [
      "ai-agent-app",
      "auth-better-auth",
      "backend-api",
      "custom-domain",
      "deploy-github-pages",
      "deploy-netlify",
      "deploy-vercel",
      "hackathon",
      "high-assurance-polyglot",
      "mobile-app",
      "robotics",
      "robotics-embedded",
      "robotics-ros2",
      "robotics-sim",
      "saas-data-backend",
      "web-app",
    ],
  );
  for (const p of cat.profiles) {
    assert.equal(p.verificationStatus, "first-party-curated");
    assert.equal(p.sourceUrl, null);
    assert.ok(existsSync(join(REPO_ROOT, p.templateRef)));
  }

  const ciVal = validateCiTemplates(REPO_ROOT);
  assert.equal(ciVal.ok, true, ciVal.errors.join("\n"));
  assert.equal(ciVal.count, 5);
});

test("ske list --kind project-profile and add/remove work in local and team modes", () => {
  const localDir = makeTempDir("ske-pr7-local-");
  const teamDir = makeTempDir("ske-pr7-team-");
  try {
    // Local mode
    gitInit(localDir);
    writeFileSync(join(localDir, ".gitignore"), "node_modules/\n", "utf8");
    spawnSync("git", ["add", ".gitignore"], { cwd: localDir });
    spawnSync("git", ["commit", "-q", "-m", "chore: init"], { cwd: localDir });
    assert.equal(runSke(["init", localDir, "--mode", "local", "--profile", "standard"], localDir).status, 0);

    const listRes = runSke(["list", localDir, "--kind", "project-profile", "--json"], localDir);
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout);
    assert.equal(listJson.total, 16);
    assert.equal(listJson.packs.length, 0);
    assert.equal(listJson.profiles.length, 16);

    const badKind = runSke(["list", localDir, "--kind", "bogus"], localDir);
    assert.equal(badKind.status, 2);

    const addGh = runSke(["add", "deploy-github-pages", localDir, "--json"], localDir);
    assert.equal(addGh.status, 0, addGh.stderr);
    assert.equal(JSON.parse(addGh.stdout).targetPath, ".ske/profiles/deploy-github-pages/PROFILE.md");
    assert.equal(existsSync(join(localDir, ".ske/profiles/deploy-github-pages/PROFILE.md")), true);

    const addAuth = runSke(["add", "auth-better-auth", localDir, "--json"], localDir);
    assert.equal(addAuth.status, 0, addAuth.stderr);
    assert.equal(existsSync(join(localDir, ".ske/profiles/auth-better-auth/PROFILE.md")), true);

    // .gitignore untouched, .git/info/exclude contains installed local profile entries, ske check passes
    assert.equal(readFileSync(join(localDir, ".gitignore"), "utf8"), "node_modules/\n");
    const excl = readFileSync(join(localDir, ".git/info/exclude"), "utf8");
    assert.ok(excl.includes(".ske/profiles/deploy-github-pages/PROFILE.md"));
    assert.equal(runSke(["check", localDir], localDir).status, 0);

    // Remove works cleanly
    assert.equal(runSke(["remove", "deploy-github-pages", localDir], localDir).status, 0);
    assert.equal(existsSync(join(localDir, ".ske/profiles/deploy-github-pages/PROFILE.md")), false);

    // Team mode
    gitInit(teamDir);
    assert.equal(runSke(["init", teamDir, "--mode", "team", "--profile", "standard"], teamDir).status, 0);
    const addTeam = runSke(["add", "deploy-vercel", teamDir, "--json"], teamDir);
    assert.equal(addTeam.status, 0, addTeam.stderr);
    assert.equal(JSON.parse(addTeam.stdout).targetPath, "docs/profiles/deploy-vercel.md");
    assert.equal(existsSync(join(teamDir, "docs/profiles/deploy-vercel.md")), true);

    assert.equal(spawnSync("git", ["check-ignore", "-q", EXTENSIONS_STATE_REL], { cwd: teamDir }).status, 0);
    assert.notEqual(spawnSync("git", ["check-ignore", "-q", "docs/profiles/deploy-vercel.md"], { cwd: teamDir }).status, 0);
    assert.equal(runSke(["check", teamDir], teamDir).status, 0);
  } finally {
    rmSync(localDir, { recursive: true, force: true });
    rmSync(teamDir, { recursive: true, force: true });
  }
});

test("ske ci is mode-aware, supports optional CD safely, protects local edits, and never excludes workflows", () => {
  const localDir = makeTempDir("ske-pr7-ci-local-");
  const teamDir = makeTempDir("ske-pr7-ci-team-");
  try {
    // Local mode
    gitInit(localDir);
    assert.equal(runSke(["init", localDir, "--mode", "local", "--profile", "hackathon"], localDir).status, 0);

    const dry = runSke(["ci", localDir, "--cd", "github-pages", "--dry-run", "--json"], localDir);
    assert.equal(dry.status, 0, dry.stderr);
    const dryJson = JSON.parse(dry.stdout);
    assert.equal(dryJson.dryRun, true);
    assert.ok(dryJson.warnings.some((w) => w.includes(".git/info/exclude")));
    assert.equal(existsSync(join(localDir, SKE_CI_WORKFLOW_REL)), false);
    assert.equal(existsSync(join(localDir, SKE_CD_WORKFLOW_REL)), false);

    const ciLocal = runSke(["ci", localDir, "--cd", "netlify", "--json"], localDir);
    assert.equal(ciLocal.status, 0, ciLocal.stderr);
    const ciLocalText = readFileSync(join(localDir, SKE_CI_WORKFLOW_REL), "utf8");
    assert.match(ciLocalText, /mode: local/);
    assert.doesNotMatch(ciLocalText, /ske-team-checks/);
    const cdNetlify = readFileSync(join(localDir, SKE_CD_WORKFLOW_REL), "utf8");
    assert.match(cdNetlify, /workflow_dispatch/);
    assert.match(cdNetlify, /secrets\.NETLIFY_AUTH_TOKEN/);

    // Workflow files must never be added to .git/info/exclude
    const excl = readFileSync(join(localDir, ".git/info/exclude"), "utf8");
    assert.ok(!excl.includes(SKE_CI_WORKFLOW_REL));
    assert.ok(!excl.includes(SKE_CD_WORKFLOW_REL));

    // Local edit protection without --force
    writeFileSync(join(localDir, SKE_CI_WORKFLOW_REL), "# custom workflow\n", "utf8");
    assert.equal(runSke(["ci", localDir], localDir).status, 1);
    assert.equal(runSke(["ci", localDir, "--force"], localDir).status, 0);

    // Unknown option / invalid --cd exits 2
    assert.equal(runSke(["ci", localDir, "--bogus"], localDir).status, 2);
    assert.equal(runSke(["ci", localDir, "--cd", "ftp"], localDir).status, 2);

    // ske init --cd without --with-ci exits 2
    assert.equal(runSke(["init", teamDir, "--cd", "vercel"], teamDir).status, 2);

    // ske init --with-ci --cd vercel in team mode
    gitInit(teamDir);
    const initWithCi = runSke(["init", teamDir, "--mode", "team", "--profile", "standard", "--with-ci", "--cd", "vercel"], teamDir);
    assert.equal(initWithCi.status, 0, initWithCi.stderr);
    const ciTeamText = readFileSync(join(teamDir, SKE_CI_WORKFLOW_REL), "utf8");
    assert.match(ciTeamText, /mode: team/);
    assert.match(ciTeamText, /ske-team-checks/);
    assert.doesNotMatch(ciTeamText, /\bnpx\s+/);
    const cdVercelText = readFileSync(join(teamDir, SKE_CD_WORKFLOW_REL), "utf8");
    assert.match(cdVercelText, /workflow_dispatch/);
    assert.match(cdVercelText, /secrets\.VERCEL_TOKEN/);
  } finally {
    rmSync(localDir, { recursive: true, force: true });
    rmSync(teamDir, { recursive: true, force: true });
  }
});

test("stage-aware ske release-prep writes 4 honest draft files, links installed deploy profile, and rejects unsafe tags", () => {
  const dir = makeTempDir("ske-pr7-rel-");
  try {
    gitInit(dir);
    assert.equal(runSke(["init", dir, "--mode", "team", "--profile", "standard"], dir).status, 0);
    assert.equal(runSke(["add", "deploy-github-pages", dir], dir).status, 0);
    spawnSync("git", ["add", "."], { cwd: dir });
    spawnSync("git", ["commit", "-q", "-m", "chore: baseline"], { cwd: dir });

    // Reject shell-injection tag and invalid stage
    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v1.0.0;echo pwn"], dir).status, 2);
    assert.equal(runSke(["release-prep", dir, "--stage", "staging", "--tag", "v0.2.0"], dir).status, 2);

    // Dry run must not write files
    const dry = runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0-mvp.1", "--dry-run", "--json"], dir);
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(JSON.parse(dry.stdout).dryRun, true);
    assert.equal(existsSync(join(dir, "release/RELEASE_NOTES.md")), false);

    // Write production drafts
    const writeRes = runSke(["release-prep", dir, "--stage", "production", "--tag", "v0.2.0", "--json"], dir);
    assert.equal(writeRes.status, 0, writeRes.stderr);
    const json = JSON.parse(writeRes.stdout);
    assert.equal(json.written, true);
    assert.equal(json.autoCertified, false);
    assert.equal(json.files.length, 4);

    // No git tag was created
    const tags = spawnSync("git", ["tag", "--list"], { cwd: dir, encoding: "utf8" });
    assert.equal(tags.stdout.trim(), "");

    for (const rel of json.files) {
      const text = readFileSync(join(dir, rel), "utf8");
      assert.match(text, /NOT.*automatic `production-ready` certification/);
      assert.match(text, /UNVERIFIED/);
      assert.doesNotMatch(text, /- \[x\]/i);
    }

    const deployDoc = readFileSync(join(dir, "release/DEPLOYMENT_CHECKLIST.md"), "utf8");
    assert.match(deployDoc, /deploy-github-pages/);
    assert.match(deployDoc, /docs\/profiles\/deploy-github-pages\.md/);

    const checklistDoc = readFileSync(join(dir, "release/RELEASE_CHECKLIST.md"), "utf8");
    assert.match(checklistDoc, /MVP Gates/);
    assert.match(checklistDoc, /Beta Gates/);
    assert.match(checklistDoc, /Production Gates/);

    const notesDoc = readFileSync(join(dir, "release/RELEASE_NOTES.md"), "utf8");
    assert.match(notesDoc, /git tag -a v0\.2\.0 -m "release: v0\.2\.0"/);

    // Refuse overwrite without --force
    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0"], dir).status, 1);
    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0", "--force"], dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("always-loaded token budget remains <= 2000 tokens", () => {
  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const rel of files) {
    const text = readFileSync(join(REPO_ROOT, rel), "utf8");
    total += Math.round(text.length / 4);
  }
  assert.ok(total <= 2000, `always-loaded budget exceeded: ${total} > 2000`);
});
