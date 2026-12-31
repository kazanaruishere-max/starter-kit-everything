import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadCoreInstructions, renderTarget } from "../scripts/adapters/renderer.mjs";
import { validateProjectProfileCatalog } from "../scripts/extensions.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");
const PKG = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    shell: false,
  });
}

function makeTempDir(prefix = "ske-pr8-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function gitInit(dir) {
  assert.equal(spawnSync("git", ["init", "-b", "main", "-q"], { cwd: dir }).status, 0);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: dir });
}

test("PR-8.1: package.json is 0.4.1, private: true, zero runtime deps, and ske --version matches", () => {
  assert.equal(PKG.version, "0.4.1");
  assert.equal(PKG.private, true);
  assert.equal(Object.keys(PKG.dependencies ?? {}).length, 0);

  const verRes = runSke(["--version"]);
  assert.equal(verRes.status, 0, verRes.stderr);
  assert.equal(verRes.stdout.trim(), PKG.version);
});

test("PR-8.2: diagram template and token log template are valid, copied on standard init, excluded locally, and packed", () => {
  const diagPath = join(REPO_ROOT, "docs/project/diagram-template.md");
  const tokenLogPath = join(REPO_ROOT, "docs/project/token-log-template.md");
  assert.ok(existsSync(diagPath));
  assert.ok(existsSync(tokenLogPath));
  const diagText = readFileSync(diagPath, "utf8");
  assert.match(diagText, /```mermaid/);
  assert.match(diagText, /System Context & Boundaries/);
  assert.match(diagText, /Primary Request \/ Data Flow/);

  const dir = makeTempDir("ske-pr8-init-");
  try {
    gitInit(dir);
    writeFileSync(join(dir, ".gitignore"), "node_modules/\n", "utf8");
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);
    assert.equal(existsSync(join(dir, "docs/project/diagram-template.md")), true);

    const excl = readFileSync(join(dir, ".git/info/exclude"), "utf8");
    assert.match(excl, /^docs\/project\/diagram-template\.md$/m);
    assert.equal(runSke(["check", dir], dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const packRes = spawnSync("npm", ["pack", "--dry-run"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  assert.equal(packRes.status, 0, packRes.stderr);
  const packOut = `${packRes.stdout}\n${packRes.stderr}`;
  assert.match(packOut, /docs\/project\/diagram-template\.md/);
  assert.match(packOut, /docs\/project\/token-log-template\.md/);
  assert.match(packOut, new RegExp(`ske-tooling-${PKG.version.replace(/\./g, "\\.")}\\.tgz`));
});

test("PR-8.3: unslop includes visual/UI rules <= 60 lines; core instructions include brownfield & diagram rules <= 2000 tokens", () => {
  const unslopPath = join(REPO_ROOT, "templates/skill-packs/unslop/SKILL.md");
  const unslopText = readFileSync(unslopPath, "utf8");
  const unslopLines = unslopText.replace(/\r?\n$/, "").split(/\r?\n/).length;
  assert.ok(unslopLines <= 60, `unslop SKILL.md has ${unslopLines} lines (> 60)`);
  assert.match(unslopText, /Visual & UI Anti-Slop/i);
  assert.match(unslopText, /contrast/i);
  assert.match(unslopText, /gradient/i);

  const instr = loadCoreInstructions(REPO_ROOT);
  const agents = renderTarget("agents-core", instr, { adapterId: "agents-core" });
  assert.match(agents, /Brownfield/i);
  assert.match(agents, /ske scan/);
  assert.match(agents, /ske adopt/);
  assert.match(agents, /docs\/project\/diagram-template\.md/);

  const alwaysLoaded = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const rel of alwaysLoaded) {
    total += Math.ceil(readFileSync(join(REPO_ROOT, rel), "utf8").length / 4);
  }
  assert.ok(total <= 2000, `always-loaded tokens ${total} > 2000`);
});

test("PR-8.4: 3 new domain profiles validate and install/remove via ske add/remove", () => {
  const validation = validateProjectProfileCatalog(REPO_ROOT);
  assert.equal(validation.ok, true, validation.errors.join("\n"));

  const dir = makeTempDir("ske-pr8-profiles-");
  try {
    gitInit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);

    const listRes = runSke(["list", dir, "--kind", "project-profile", "--json"], dir);
    assert.equal(listRes.status, 0, listRes.stderr);
    const ids = JSON.parse(listRes.stdout).profiles.map((p) => p.id);
    for (const id of ["web-app", "mobile-app", "backend-api"]) {
      assert.ok(ids.includes(id), `missing profile ${id} in ske list`);
      const profileText = readFileSync(join(REPO_ROOT, `templates/project-profiles/${id}/PROFILE.md`), "utf8");
      const lineCount = profileText.replace(/\r?\n$/, "").split(/\r?\n/).length;
      assert.ok(lineCount <= 60, `${id} PROFILE.md exceeds 60 lines (${lineCount})`);
      assert.equal(runSke(["add", id, dir], dir).status, 0);
      assert.equal(existsSync(join(dir, `.ske/profiles/${id}/PROFILE.md`)), true);
      assert.equal(runSke(["remove", id, dir], dir).status, 0);
      assert.equal(existsSync(join(dir, `.ske/profiles/${id}/PROFILE.md`)), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PR-8.5: docs/i18n READMEs are synced to v0.2.x/v0.3.x/v0.4.x and local relative links resolve", () => {
  const i18nDir = join(REPO_ROOT, "docs/i18n");
  const locales = readdirSync(i18nDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.ok(locales.includes("id"));
  assert.ok(locales.length >= 8, `expected >= 8 locales, got ${locales.length}`);

  const linkRe = /(?:\]\((?!https?:\/\/|#)([^)]+)\)|href="(?!https?:\/\/|#)([^"]+)")/g;
  for (const locale of locales) {
    const file = join(i18nDir, locale, "README.md");
    assert.ok(existsSync(file), `missing ${locale}/README.md`);
    const text = readFileSync(file, "utf8");
    assert.ok(text.trim().length > 100, `${locale}/README.md looks too short`);
    assert.match(text, /synced_rev:\s*v0\.(?:2\.0|3\.[012]|4\.0)/);
    assert.match(text, /README\.md/);

    for (const match of text.matchAll(linkRe)) {
      const target = match[1] || match[2];
      const resolved = resolve(dirname(file), target);
      assert.ok(existsSync(resolved), `broken link in docs/i18n/${locale}/README.md: ${target}`);
    }
  }
});
