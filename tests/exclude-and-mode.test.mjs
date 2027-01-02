import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXCLUDE_END_MARKER,
  EXCLUDE_START_MARKER,
  PENDING_EXCLUDE_REL,
  TEAM_GITIGNORE_START_MARKER,
  removeManagedBlockFromText,
  removeManagedExcludeBlock,
  resolveGitExcludePath,
  upsertManagedBlock,
  writeManagedExclude,
} from "../scripts/exclude.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function runSke(args, cwd = tmpdir()) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function makeTempDir(prefix = "ske-pr2-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function initGitRepo(dir, branch = "feat/pr2-test") {
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.name", "SKE Test"]);
  git(dir, ["config", "user.email", "ske@example.com"]);
  writeFileSync(join(dir, ".gitignore"), "node_modules/\ndist/\n", "utf8");
  writeFileSync(join(dir, "app.mjs"), "export const ok = true;\n", "utf8");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "chore: initial"]);
  if (branch !== "main") {
    git(dir, ["checkout", "-b", branch]);
  }
}

test("exclude: idempotent upsert, preserves user entries and CRLF/LF, fails fast on corrupt markers", () => {
  // LF preservation + user rule preservation
  const lfInput = "# user comment\n*.log\n";
  const lf1 = upsertManagedBlock(lfInput, ["AGENTS.md", ".ske/"]);
  assert.equal(lf1.ok, true);
  assert.equal(lf1.action, "added");
  assert.equal(lf1.content.includes("\r\n"), false);
  assert.match(lf1.content, /^# user comment\n\*\.log\n\n# >>> SKE-MANAGED >>>/);

  // Idempotent second call
  const lf2 = upsertManagedBlock(lf1.content, ["AGENTS.md", ".ske/"]);
  assert.equal(lf2.ok, true);
  assert.equal(lf2.changed, false);
  assert.equal(lf2.action, "unchanged");

  // Update replaces only inside markers
  const lf3 = upsertManagedBlock(lf1.content, ["AGENTS.md", ".ske/", "CLAUDE.md"]);
  assert.equal(lf3.ok, true);
  assert.equal(lf3.action, "updated");
  assert.match(lf3.content, /CLAUDE\.md/);
  assert.match(lf3.content, /^# user comment\n\*\.log\n/);

  // CRLF preservation
  const crlfInput = "# win rules\r\n*.tmp\r\n";
  const crlfRes = upsertManagedBlock(crlfInput, ["AGENTS.md", "VERIFY.md"]);
  assert.equal(crlfRes.ok, true);
  assert.equal(crlfRes.content.includes("\r\n"), true);
  assert.doesNotMatch(crlfRes.content.replace(/\r\n/g, ""), /\n/);

  // Remove preserves user rules cleanly
  const removed = removeManagedBlockFromText(lf3.content);
  assert.equal(removed.ok, true);
  assert.equal(removed.removed, true);
  assert.equal(removed.content, "# user comment\n*.log\n");

  // Corrupt single marker fails fast
  const corrupt = `# user\n${EXCLUDE_START_MARKER}\nAGENTS.md\n`;
  const corruptUpsert = upsertManagedBlock(corrupt, ["AGENTS.md"]);
  assert.equal(corruptUpsert.ok, false);
  assert.equal(corruptUpsert.corrupt, true);

  const corruptRemove = removeManagedBlockFromText(`# user\n${EXCLUDE_END_MARKER}\n`);
  assert.equal(corruptRemove.ok, false);
  assert.equal(corruptRemove.corrupt, true);
});

test("init --mode local: writes .git/info/exclude, leaves .gitignore untouched, creates manifest", () => {
  const dir = makeTempDir("ske-pr2-local-");
  try {
    initGitRepo(dir);
    const gitignoreBefore = readFileSync(join(dir, ".gitignore"), "utf8");
    const exclInfo = resolveGitExcludePath(dir);
    assert.equal(exclInfo.ok, true);
    writeFileSync(exclInfo.excludePath, "# custom local exclude\n*.bak\n", "utf8");

    const res = runSke(["init", dir, "--tier", "strict", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.mode, "local");
    assert.equal(json.tier, "strict");

    // .gitignore must be 100% untouched
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), gitignoreBefore);

    // .git/info/exclude contains custom rule + SKE-MANAGED block
    const exclText = readFileSync(exclInfo.excludePath, "utf8");
    assert.match(exclText, /# custom local exclude\n\*\.bak/);
    assert.match(exclText, new RegExp(EXCLUDE_START_MARKER));
    assert.match(exclText, /AGENTS\.md/);
    assert.match(exclText, /docs\/project\/task-packet-template\.md/);
    assert.match(exclText, new RegExp(EXCLUDE_END_MARKER));

    // Manifest created with sha256 + ownership
    const manifestPath = join(dir, ".ske/state/managed-manifest.json");
    assert.equal(existsSync(manifestPath), true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.mode, "local");
    assert.equal(manifest.tier, "strict");
    assert.equal(manifest.files["AGENTS.md"].ownership, "ske-managed");
    assert.equal(manifest.files[".handoff/DISCOVERY.md"].ownership, "operator-owned");
    assert.equal(manifest.files["ske.config.json"].ownership, "operator-owned");

    // BUG-02: ske check validates init-generated ske.config.json cleanly (strict requires VERIFY.md populated)
    writeFileSync(join(dir, "VERIFY.md"), "# Verification\n\nConfigured.\n", "utf8");
    const checkRes = runSke(["check", dir, "--strict", "--json"]);
    assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);
    const checkJson = JSON.parse(checkRes.stdout);
    assert.equal(checkJson.ok, true);
    assert.equal(checkJson.warnings.length, 0);

    // git status must not show any SKE artifacts as untracked
    const status = git(dir, ["status", "--short"]);
    assert.equal(status, "", `expected clean git status in local mode, got: ${status}`);

    // --clean-exclude removes managed block without touching user rules
    const cleanRes = runSke(["init", dir, "--clean-exclude", "--json"]);
    assert.equal(cleanRes.status, 0, cleanRes.stderr || cleanRes.stdout);
    const afterClean = readFileSync(exclInfo.excludePath, "utf8");
    assert.doesNotMatch(afterClean, /SKE-MANAGED/);
    assert.match(afterClean, /# custom local exclude\n\*\.bak/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("exclude: git worktree uses --git-path info/exclude correctly", () => {
  const mainRepo = makeTempDir("ske-pr2-wt-main-");
  const wtDir = makeTempDir("ske-pr2-wt-branch-");
  try {
    initGitRepo(mainRepo, "main");
    rmSync(wtDir, { recursive: true, force: true });
    git(mainRepo, ["worktree", "add", "-b", "feat/wt", wtDir]);

    const exclInfo = resolveGitExcludePath(wtDir);
    assert.equal(exclInfo.ok, true);
    const res = writeManagedExclude(wtDir, ["AGENTS.md", ".ske/"]);
    assert.equal(res.ok, true);
    assert.equal(res.isGitRepo, true);
    assert.equal(existsSync(exclInfo.excludePath), true);
    assert.match(readFileSync(exclInfo.excludePath, "utf8"), /AGENTS\.md/);
  } finally {
    try { git(mainRepo, ["worktree", "remove", "--force", wtDir]); } catch { /* ignore */ }
    rmSync(mainRepo, { recursive: true, force: true });
    rmSync(wtDir, { recursive: true, force: true });
  }
});

test("exclude: non-git fallback saves exclude-pending.json and ske sync applies after git init", () => {
  const dir = makeTempDir("ske-pr2-nogit-");
  try {
    const initRes = runSke(["init", dir, "--preset", "minimal", "--json"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.exclude.pending, true);
    assert.ok(initJson.warnings.length >= 1);
    assert.equal(existsSync(join(dir, ".gitignore")), false, ".gitignore must not be created");
    assert.equal(existsSync(join(dir, ...PENDING_EXCLUDE_REL.split("/"))), true);

    // Initialize git later
    git(dir, ["init", "-b", "main"]);

    // ske check warns (exit 0) and fails with --strict (exit 1)
    const warnCheck = runSke(["check", dir, "--json"]);
    assert.equal(warnCheck.status, 0, warnCheck.stderr || warnCheck.stdout);
    assert.ok(JSON.parse(warnCheck.stdout).warnings.length >= 1);

    const strictCheck = runSke(["check", dir, "--strict", "--json"]);
    assert.equal(strictCheck.status, 1);

    // ske sync applies pending exclude and removes exclude-pending.json
    const syncRes = runSke(["sync", dir]);
    assert.equal(syncRes.status, 0, syncRes.stderr || syncRes.stdout);
    assert.match(syncRes.stdout, /applied .* pending exclude/);
    assert.equal(existsSync(join(dir, ...PENDING_EXCLUDE_REL.split("/"))), false);

    const exclInfo = resolveGitExcludePath(dir);
    assert.match(readFileSync(exclInfo.excludePath, "utf8"), /AGENTS\.md/);

    // Now strict check passes
    const okStrict = runSke(["check", dir, "--strict", "--json"]);
    assert.equal(okStrict.status, 0, okStrict.stderr || okStrict.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("init --mode team: separates runtime state into .gitignore and cleans previous local exclude on --force", () => {
  const dir = makeTempDir("ske-pr2-team-");
  try {
    initGitRepo(dir);
    // Start in local mode
    assert.equal(runSke(["init", dir, "--mode", "local", "--preset", "standard"]).status, 0);
    const exclInfo = resolveGitExcludePath(dir);
    assert.match(readFileSync(exclInfo.excludePath, "utf8"), /SKE-MANAGED/);

    // Switch to team mode with --force
    const teamRes = runSke(["init", dir, "--mode", "team", "--tier", "strict", "--force", "--json"]);
    assert.equal(teamRes.status, 0, teamRes.stderr || teamRes.stdout);
    const teamJson = JSON.parse(teamRes.stdout);
    assert.equal(teamJson.ok, true);
    assert.equal(teamJson.mode, "team");

    const cfg = JSON.parse(readFileSync(join(dir, "ske.config.json"), "utf8"));
    assert.equal(cfg.mode, "team");

    const gitignore = readFileSync(join(dir, ".gitignore"), "utf8");
    assert.match(gitignore, new RegExp(TEAM_GITIGNORE_START_MARKER));
    assert.match(gitignore, /\.ske\//);
    assert.match(gitignore, /\.handoff\/STATE\.md/);
    assert.doesNotMatch(gitignore, /AGENTS\.md/);

    // Local exclude block should be cleaned
    assert.doesNotMatch(readFileSync(exclInfo.excludePath, "utf8"), /SKE-MANAGED/);

    // Shareable artifacts appear in git status; runtime state does not
    const untracked = git(dir, ["ls-files", "--others", "--exclude-standard"]).split(/\r?\n/).filter(Boolean);
    assert.ok(untracked.includes("AGENTS.md"));
    assert.ok(untracked.includes("ske.config.json"));
    assert.ok(untracked.includes(".handoff/DISCOVERY.md"));
    assert.equal(untracked.some((f) => f.startsWith(".ske/")), false);
    assert.equal(untracked.includes(".handoff/STATE.md"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("BUG-03: manifest-based ske upgrade works outside git repo without git show, skips operator-owned and local edits", () => {
  const dir = makeTempDir("ske-pr2-upgrade-");
  try {
    const initRes = runSke(["init", dir, "--tier", "strict", "--mode", "local", "--json"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    // Simulate an older managed file & a locally modified managed file & operator-owned edit
    const manifestPath = join(dir, ".ske/state/managed-manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.skeVersion = "0.0.9";
    manifest.files["AGENTS.md"].sha256 = "0000000000000000000000000000000000000000000000000000000000000000";
    // Write AGENTS.md matching old manifest hash (so it's clean relative to manifest -> should update)
    const oldAgents = "# OLD AGENTS\n";
    writeFileSync(join(dir, "AGENTS.md"), oldAgents, "utf8");
    const { sha256Content } = { sha256Content: null };
    void sha256Content;
    // Set manifest hash of AGENTS.md to actual oldAgents hash (LF) using node crypto
    const cryptoRes = spawnSync(process.execPath, ["-e", "import('node:crypto').then(c=>console.log(c.createHash('sha256').update('# OLD AGENTS\\n').digest('hex')))"], { encoding: "utf8" });
    manifest.files["AGENTS.md"].sha256 = cryptoRes.stdout.trim();

    // Edit task-packet-template.md locally so hash mismatches manifest -> local-edit-skipped
    const localPacket = "# USER EDITED PACKET\n";
    writeFileSync(join(dir, "docs/project/task-packet-template.md"), localPacket, "utf8");

    // Edit operator-owned file -> always skipped
    const customDiscovery = "# MY DISCOVERY\n";
    writeFileSync(join(dir, ".handoff/DISCOVERY.md"), customDiscovery, "utf8");
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    // Dry-run
    const dry = runSke(["upgrade", "--root", dir]);
    assert.equal(dry.status, 0, dry.stderr || dry.stdout);
    assert.match(dry.stdout, /upgrade \(manifest\): v0\.0\.9/);
    assert.match(dry.stdout, /WOULD UPDATE: AGENTS\.md/);
    assert.match(dry.stdout, /local-edit-skipped.*docs\/project\/task-packet-template\.md/);
    assert.match(dry.stdout, /SKIP \(operator-owned\): \.handoff\/DISCOVERY\.md/);
    assert.equal(readFileSync(join(dir, "AGENTS.md"), "utf8"), oldAgents);

    // Apply without --force updates AGENTS.md, skips local edit & operator-owned, returns 1
    const apply = runSke(["upgrade", "--root", dir, "--apply"]);
    assert.equal(apply.status, 1);
    assert.notEqual(readFileSync(join(dir, "AGENTS.md"), "utf8"), oldAgents);
    assert.equal(readFileSync(join(dir, "docs/project/task-packet-template.md"), "utf8"), localPacket);
    assert.equal(readFileSync(join(dir, ".handoff/DISCOVERY.md"), "utf8"), customDiscovery);

    // Apply with --force updates local-edited managed file, still skips operator-owned
    const forced = runSke(["upgrade", "--root", dir, "--apply", "--force"]);
    assert.equal(forced.status, 0, forced.stderr || forced.stdout);
    assert.notEqual(readFileSync(join(dir, "docs/project/task-packet-template.md"), "utf8"), localPacket);
    assert.equal(readFileSync(join(dir, ".handoff/DISCOVERY.md"), "utf8"), customDiscovery);

    // Manifest version updated
    const updatedManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const pkgVersion = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).version;
    assert.equal(updatedManifest.skeVersion, pkgVersion);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("guard in --mode local ignores excluded SKE artifacts outside allowedPaths", () => {
  const dir = makeTempDir("ske-pr2-guard-");
  const pktDir = makeTempDir("ske-pr2-pkt-");
  try {
    initGitRepo(dir, "feat/local-guard");
    const baseCommit = git(dir, ["rev-parse", "HEAD"]);
    assert.equal(runSke(["init", dir, "--mode", "local", "--preset", "standard"]).status, 0);

    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src/feature.mjs"), "export const x = 1;\n", "utf8");

    const pktPath = join(pktDir, "packet.json");
    writeFileSync(
      pktPath,
      JSON.stringify({
        id: "LOCAL-1",
        objective: "Verify SKE local artifacts do not trigger scope violation",
        baseCommit,
        status: "in_progress",
        dependencies: [],
        allowedPaths: ["src/**"],
        forbiddenPaths: [],
        riskTier: "B",
        acceptanceCriteria: ["guard passes"],
        verificationCommands: ["node --test"],
      }),
      "utf8",
    );

    const guardRes = runSke(["guard", "--root", dir, "--packet", pktPath, "--json"]);
    assert.equal(guardRes.status, 0, guardRes.stderr || guardRes.stdout);
    const guardJson = JSON.parse(guardRes.stdout);
    assert.equal(guardJson.ok, true);
    assert.deepEqual(guardJson.changedFiles, ["src/feature.mjs"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(pktDir, { recursive: true, force: true });
  }
});

test("clean-up check: removeManagedExcludeBlock removes pending file in non-git dir safely", () => {
  const dir = makeTempDir("ske-pr2-clean-");
  try {
    writeManagedExclude(dir, ["AGENTS.md"]);
    assert.equal(existsSync(join(dir, ...PENDING_EXCLUDE_REL.split("/"))), true);
    const res = removeManagedExcludeBlock(dir);
    assert.equal(res.ok, true);
    assert.equal(res.pendingRemoved, true);
    assert.equal(existsSync(join(dir, ...PENDING_EXCLUDE_REL.split("/"))), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
