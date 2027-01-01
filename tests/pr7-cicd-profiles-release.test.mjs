import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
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

test("CI templates are valid", () => {
  const ciVal = validateCiTemplates(REPO_ROOT);
  assert.equal(ciVal.ok, true, ciVal.errors.join("\n"));
  assert.equal(ciVal.count, 5);
});

test("ske ci and init --with-ci work in local and team modes", () => {
  const localDir = makeTempDir("ske-pr7-ci-local-");
  const teamDir = makeTempDir("ske-pr7-ci-team-");
  try {
    gitInit(localDir);
    assert.equal(runSke(["init", localDir, "--mode", "local", "--tier", "lite"], localDir).status, 0);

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

    const excl = readFileSync(join(localDir, ".git/info/exclude"), "utf8");
    assert.ok(!excl.includes(SKE_CI_WORKFLOW_REL));
    assert.ok(!excl.includes(SKE_CD_WORKFLOW_REL));

    writeFileSync(join(localDir, SKE_CI_WORKFLOW_REL), "# custom workflow\n", "utf8");
    assert.equal(runSke(["ci", localDir], localDir).status, 1);
    assert.equal(runSke(["ci", localDir, "--force"], localDir).status, 0);

    assert.equal(runSke(["ci", localDir, "--bogus"], localDir).status, 2);
    assert.equal(runSke(["ci", localDir, "--cd", "ftp"], localDir).status, 2);
    assert.equal(runSke(["init", teamDir, "--cd", "vercel"], teamDir).status, 2);

    gitInit(teamDir);
    const initWithCi = runSke(["init", teamDir, "--mode", "team", "--tier", "standard", "--with-ci", "--cd", "vercel"], teamDir);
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

test("stage-aware ske release-prep writes 4 honest draft files and rejects unsafe tags", () => {
  const dir = makeTempDir("ske-pr7-rel-");
  try {
    gitInit(dir);
    assert.equal(runSke(["init", dir, "--mode", "team", "--tier", "standard"], dir).status, 0);
    spawnSync("git", ["add", "."], { cwd: dir });
    spawnSync("git", ["commit", "-q", "-m", "chore: baseline"], { cwd: dir });

    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v1.0.0;echo pwn"], dir).status, 2);
    assert.equal(runSke(["release-prep", dir, "--stage", "staging", "--tag", "v0.2.0"], dir).status, 2);

    const dry = runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0-mvp.1", "--dry-run", "--json"], dir);
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(JSON.parse(dry.stdout).dryRun, true);
    assert.equal(existsSync(join(dir, "release/RELEASE_NOTES.md")), false);

    const writeRes = runSke(["release-prep", dir, "--stage", "production", "--tag", "v0.2.0", "--json"], dir);
    assert.equal(writeRes.status, 0, writeRes.stderr);
    const json = JSON.parse(writeRes.stdout);
    assert.equal(json.written, true);
    assert.equal(json.autoCertified, false);
    assert.equal(json.files.length, 4);

    const tags = spawnSync("git", ["tag", "--list"], { cwd: dir, encoding: "utf8" });
    assert.equal(tags.stdout.trim(), "");

    for (const rel of json.files) {
      const text = readFileSync(join(dir, rel), "utf8");
      assert.match(text, /NOT.*automatic `production-ready` certification/);
      assert.match(text, /UNVERIFIED/);
      assert.doesNotMatch(text, /- \[x\]/i);
    }

    const checklistDoc = readFileSync(join(dir, "release/RELEASE_CHECKLIST.md"), "utf8");
    assert.match(checklistDoc, /MVP Gates/);
    assert.match(checklistDoc, /Beta Gates/);
    assert.match(checklistDoc, /Production Gates/);

    const notesDoc = readFileSync(join(dir, "release/RELEASE_NOTES.md"), "utf8");
    assert.match(notesDoc, /git tag -a v0\.2\.0 -m "release: v0\.2\.0"/);

    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0"], dir).status, 1);
    assert.equal(runSke(["release-prep", dir, "--stage", "mvp", "--tag", "v0.2.0", "--force"], dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("always-loaded token budget remains <= 850 tokens", () => {
  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const rel of files) {
    const text = readFileSync(join(REPO_ROOT, rel), "utf8");
    total += Math.round(text.length / 4);
  }
  assert.ok(total <= 850, `always-loaded budget exceeded: ${total} > 850`);
});
