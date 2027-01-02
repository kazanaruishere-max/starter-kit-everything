// Regression tests for v0.5.0 Phase 4:
// 1. 2-Step Onboarding Greenfield (`ske init --json` -> `ske next --json`).
// 2. 2-Step Onboarding Brownfield (auto-detects commands, preserves user README.md & AGENTS.local.md).
// 3. Docs Parity & Zero Broken Links (EN/ID READMEs free of legacy drift & removed i18n stubs).
// 4. Version & Release-Prep Contract (`ske --version` matches package.json & `release-prep --tag v0.5.0 --json`).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");
const PKG = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    shell: false,
  });
}

function makeTempDir(prefix = "ske-p4-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function gitInit(dir) {
  const init = spawnSync("git", ["init", "-b", "main", "-q"], { cwd: dir, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: dir });
}

test("Phase 4.1: greenfield 2-step onboarding (ske init --json -> ske next --json)", () => {
  const dir = makeTempDir("ske-p4-gf-");
  try {
    gitInit(dir);
    writeFileSync(join(dir, "app.mjs"), "export const ok = true;\n", "utf8");
    spawnSync("git", ["add", "app.mjs"], { cwd: dir });
    spawnSync("git", ["commit", "-m", "chore: initial"], { cwd: dir });

    const initRes = runSke(["init", dir, "--tier", "standard", "--mode", "local", "--json"], dir);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    assert.equal(initRes.stderr.length, 0, "ske init --json must write 0 bytes to stderr");

    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.schemaVersion, 1);
    assert.equal(initJson.nextCommand, "ske next");
    assert.equal(initJson.mode, "local");
    assert.equal(initJson.tier, "standard");
    assert.ok(initJson.detectedCommands && typeof initJson.detectedCommands === "object");

    for (const rel of [
      "ske.config.json",
      "AGENTS.md",
      "GEMINI.md",
      "CLAUDE.md",
      ".handoff/PLAN.md",
      ".handoff/LOG.md",
      ".handoff/STATE.md",
    ]) {
      assert.equal(existsSync(join(dir, rel)), true, `expected '${rel}' to be created by ske init`);
    }

    const nextRes = runSke(["next", dir, "--json"], dir);
    assert.equal(nextRes.status, 0, nextRes.stdout + nextRes.stderr);
    assert.equal(nextRes.stderr.length, 0, "ske next --json must write 0 bytes to stderr");
    const nextJson = JSON.parse(nextRes.stdout);
    assert.equal(nextJson.ok, true);
    assert.equal(nextJson.schemaVersion, 1);
    assert.ok(typeof nextJson.recommendedAction === "string" && nextJson.recommendedAction.length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 4.2: brownfield ske init auto-detects commands and preserves custom README.md & AGENTS.local.md", () => {
  const dir = makeTempDir("ske-p4-bf-");
  try {
    gitInit(dir);
    const customReadme = "# My Custom Brownfield App\nDo not overwrite.\n";
    const customLocal = "# Local Overlay\nTeam rule: keep API stable.\n";
    writeFileSync(join(dir, "README.md"), customReadme, "utf8");
    writeFileSync(join(dir, "AGENTS.local.md"), customLocal, "utf8");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "brownfield-demo",
        version: "1.0.0",
        scripts: {
          test: "node -e \"process.exit(0)\"",
          lint: "node -e \"process.exit(0)\"",
          build: "node -e \"process.exit(0)\"",
        },
      }, null, 2),
      "utf8",
    );
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "index.js"), "export const v = 1;\n", "utf8");
    spawnSync("git", ["add", "."], { cwd: dir });
    spawnSync("git", ["commit", "-m", "chore: initial brownfield"], { cwd: dir });

    const initRes = runSke(["init", dir, "--json"], dir);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);
    assert.equal(initRes.stderr.length, 0, "ske init --json must write 0 bytes to stderr");

    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.ok, true);
    assert.equal(initJson.schemaVersion, 1);
    assert.equal(initJson.detectedCommands.test, "npm test");
    assert.equal(initJson.detectedCommands.lint, "npm run lint");
    assert.equal(initJson.detectedCommands.build, "npm run build");

    const cfg = JSON.parse(readFileSync(join(dir, "ske.config.json"), "utf8"));
    assert.equal(cfg.commands.test, "npm test");
    assert.equal(cfg.commands.lint, "npm run lint");
    assert.equal(cfg.commands.build, "npm run build");

    assert.equal(readFileSync(join(dir, "README.md"), "utf8"), customReadme);
    assert.equal(readFileSync(join(dir, "AGENTS.local.md"), "utf8"), customLocal);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 4.3: EN/ID READMEs have zero broken local links and zero legacy preset/i18n drift", () => {
  const removedStubs = ["ar", "es", "fr", "hi", "ja", "pt", "ru", "zh-CN"];
  const forbiddenTerms = [
    "project-profile",
    "docs/presets",
    "hackathon",
    "robotics.mjs",
    ...removedStubs.map((lang) => `docs/i18n/${lang}/`),
  ];

  for (const rel of ["README.md", "docs/i18n/id/README.md"]) {
    const file = join(REPO_ROOT, rel);
    const text = readFileSync(file, "utf8");
    const lower = text.toLowerCase();

    for (const term of forbiddenTerms) {
      assert.equal(lower.includes(term.toLowerCase()), false, `${rel} must not reference removed term '${term}'`);
    }

    const linkRe = /(?:\]\((?!https?:\/\/|#)([^)]+)\)|href="(?!https?:\/\/|#)([^"]+)")/g;
    for (const match of text.matchAll(linkRe)) {
      const target = match[1] || match[2];
      const resolved = resolve(dirname(file), target);
      assert.ok(existsSync(resolved), `broken local link in ${rel}: ${target}`);
    }
  }
});

test("Phase 4.4: version matches package.json and release-prep --tag v<version> --json passes", () => {
  assert.match(PKG.version, /^\d+\.\d+\.\d+$/);
  assert.equal(PKG.private, false);
  assert.equal(Object.keys(PKG.dependencies ?? {}).length, 0);

  const verRes = runSke(["--version"]);
  assert.equal(verRes.status, 0, verRes.stderr);
  assert.equal(verRes.stdout.trim(), PKG.version);

  const rpRes = runSke(["release-prep", "--tag", `v${PKG.version}`, "--json"]);
  assert.equal(rpRes.status, 0, rpRes.stdout + rpRes.stderr);
  assert.equal(rpRes.stderr.length, 0, "release-prep --json must write 0 bytes to stderr");
  const rpJson = JSON.parse(rpRes.stdout);
  assert.equal(rpJson.ok, true);
  assert.equal(rpJson.schemaVersion, 1);
});
