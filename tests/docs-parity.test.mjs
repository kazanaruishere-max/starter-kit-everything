// Deterministic, offline doc-parity test preventing documentation drift across
// core docs, CLI subcommands, distribution status, and Doc-Sync contracts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readText(rel) {
  return readFileSync(join(REPO_ROOT, rel), "utf8");
}

function readJson(rel) {
  return JSON.parse(readText(rel));
}

test("core docs do not contain legacy --profile or --preset CLI flags", () => {
  const docs = [
    "docs/SYSTEM_DESIGN.md",
    "docs/TEAM_WORKFLOW.md",
    "docs/EXTENSIONS.md",
    "docs/CI_CD_AND_RELEASE.md",
  ];
  for (const rel of docs) {
    const text = readText(rel);
    assert.doesNotMatch(
      text,
      /--(?:profile|preset)\b/,
      `${rel} must not contain legacy --profile or --preset references`,
    );
  }
});

test("consumer docs do not instruct projects to run node scripts/ske.mjs check", () => {
  for (const rel of ["docs/TEAM_WORKFLOW.md", "docs/EXTENSIONS.md"]) {
    const text = readText(rel);
    assert.equal(
      text.includes("node scripts/ske.mjs check"),
      false,
      `${rel} must use 'npx ske check' instead of internal 'node scripts/ske.mjs check'`,
    );
  }
});

test("docs/SYSTEM_DESIGN.md documents all core CLI subcommands registered in scripts/ske.mjs", () => {
  const skeSrc = readText("scripts/ske.mjs");
  const systemDesign = readText("docs/SYSTEM_DESIGN.md");
  const coreSubcommands = [
    "init",
    "next",
    "handoff",
    "verify",
    "check",
    "sync",
    "secret-scan",
    "audit",
    "guard",
    "uninstall",
    "mcp",
  ];
  for (const cmd of coreSubcommands) {
    assert.match(
      skeSrc,
      new RegExp(`["']?${cmd}["']?\\s*:`),
      `Expected core subcommand '${cmd}' to be registered in scripts/ske.mjs`,
    );
    assert.match(
      systemDesign,
      new RegExp(`\\b${cmd}\\b`),
      `docs/SYSTEM_DESIGN.md must document core subcommand '${cmd}'`,
    );
  }
});

test("docs/CI_CD_AND_RELEASE.md matches package.json distribution visibility", () => {
  const pkg = readJson("package.json");
  const ciDoc = readText("docs/CI_CD_AND_RELEASE.md");
  if (pkg.private === false) {
    assert.doesNotMatch(
      ciDoc,
      /"private"\s*:\s*true/,
      'docs/CI_CD_AND_RELEASE.md must not claim package is currently "private": true when package.json has "private": false',
    );
    assert.doesNotMatch(
      ciDoc,
      /belum dipublikasikan ke npm/i,
      "docs/CI_CD_AND_RELEASE.md must not claim package is unpublished when package.json has private: false",
    );
    assert.match(ciDoc, /npm publish --access public/, "docs/CI_CD_AND_RELEASE.md should document public npm publishing");
  }
});

test("Doc-Sync contracts exist in VERIFY.md and CONTRIBUTING.md", () => {
  const verifyMd = readText("VERIFY.md");
  const contributingMd = readText("CONTRIBUTING.md");
  assert.ok(verifyMd.includes("Doc-Sync Trigger Matrix"), "VERIFY.md must include 'Doc-Sync Trigger Matrix'");
  assert.ok(contributingMd.includes("Documentation Sync Contract"), "CONTRIBUTING.md must include 'Documentation Sync Contract'");
});
