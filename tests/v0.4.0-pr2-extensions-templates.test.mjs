import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateExtensionManifest } from "../scripts/extension-resolver.mjs";
import {
  formatAddReport,
  formatSkillPacksList,
  listSkillPacks,
  loadSkillPackCatalog,
  validateExtensionManifestsCatalog,
  validateProjectProfileCatalog,
  validateSkillPackCatalog,
} from "../scripts/extensions.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function baseManifest(extra = {}) {
  return {
    schemaVersion: 1,
    id: "sample-ext",
    version: "1.0.0",
    type: "skill-pack",
    requires: [],
    conflictsWith: [],
    ...extra,
  };
}

test("extension manifest validator enforces GitHub source metadata guardrails", () => {
  // Reject non-40-char hex pinnedCommit
  for (const badSha of ["main", "master", "latest", "abc123", "A".repeat(40), "0".repeat(39)]) {
    const res = validateExtensionManifest(baseManifest({ pinnedCommit: badSha }));
    assert.equal(res.ok, false, `expected pinnedCommit='${badSha}' to fail`);
  }

  // Accept valid 40-char lowercase hex pinnedCommit and null
  assert.equal(validateExtensionManifest(baseManifest({ pinnedCommit: "a".repeat(40) })).ok, true);
  assert.equal(validateExtensionManifest(baseManifest({ pinnedCommit: null })).ok, true);

  // Reject non-https or credentialed sourceUrl
  for (const badUrl of [
    "http://github.com/org/repo",
    "file:///etc/passwd",
    "https://user:pass@github.com/org/repo",
    "https://token@github.com/org/repo",
    "not-a-url",
  ]) {
    const res = validateExtensionManifest(baseManifest({ sourceUrl: badUrl }));
    assert.equal(res.ok, false, `expected sourceUrl='${badUrl}' to fail`);
  }
  assert.equal(validateExtensionManifest(baseManifest({ sourceUrl: "https://github.com/org/repo" })).ok, true);

  // Reject always-loaded loadMode
  const alwaysLoaded = validateExtensionManifest(baseManifest({ loadMode: "always-loaded" }));
  assert.equal(alwaysLoaded.ok, false);
  assert.equal(validateExtensionManifest(baseManifest({ loadMode: "lazy-load" })).ok, true);
  assert.equal(validateExtensionManifest(baseManifest({ loadMode: "reference-only" })).ok, true);

  // Reject CC-BY-4.0 without attributionRequired
  const missingAttr = validateExtensionManifest(baseManifest({ license: "CC-BY-4.0", attributionRequired: null }));
  assert.equal(missingAttr.ok, false);
  const withAttr = validateExtensionManifest(baseManifest({ license: "CC-BY-4.0", attributionRequired: "Author Name" }));
  assert.equal(withAttr.ok, true);

  // Reject invalid integrity format
  assert.equal(validateExtensionManifest(baseManifest({ integrity: "md5-abc" })).ok, false);
  assert.equal(validateExtensionManifest(baseManifest({ integrity: `sha256-${"f".repeat(64)}` })).ok, true);

  // Keep additionalProperties: false strict
  const unknownProp = validateExtensionManifest(baseManifest({ unexpectedField: true }));
  assert.equal(unknownProp.ok, false);
});

test("repo catalogs and all extension manifests pass strict validation", () => {
  const packVal = validateSkillPackCatalog(REPO_ROOT);
  assert.equal(packVal.ok, true, packVal.errors.join("\n"));
  assert.equal(packVal.count, 6);

  const profVal = validateProjectProfileCatalog(REPO_ROOT);
  assert.equal(profVal.ok, true, profVal.errors.join("\n"));
  assert.equal(profVal.count, 16);

  const extVal = validateExtensionManifestsCatalog(REPO_ROOT);
  assert.equal(extVal.ok, true, extVal.errors.join("\n"));
  assert.equal(extVal.count, packVal.count + profVal.count);
});

test("5 GitHub target packs enforce license, attribution, costTier, loadMode, and core conflict rules", () => {
  const cat = loadSkillPackCatalog(REPO_ROOT);
  assert.equal(cat.ok, true);
  const byId = new Map(cat.packs.map((p) => [p.id, p]));

  for (const p of cat.packs) {
    assert.notEqual(p.loadMode, "always-loaded", `${p.id} must never be always-loaded`);
    assert.ok(["lazy-load", "reference-only"].includes(p.loadMode));
    if (p.pinnedCommit !== null) {
      assert.match(p.pinnedCommit, /^[0-9a-f]{40}$/);
    }
    if (p.verificationStatus === "first-party-curated") {
      assert.equal(p.trustLevel, "first-party-verified");
      assert.match(String(p.integrity), /^sha256-[0-9a-f]{64}$/);
    } else {
      assert.equal(p.trustLevel, "external-unverified");
      assert.equal(p.integrity, null);
    }
  }

  const unslop = byId.get("unslop");
  assert.equal(unslop.license, "CC-BY-4.0");
  assert.match(unslop.attributionRequired, /Damir Sokolovsky/);
  assert.ok(unslop.externalDependencies.includes("playwright"));

  const sec = byId.get("security-audit");
  assert.equal(sec.costTier, "heavy-paid-audit");
  assert.equal(sec.loadMode, "reference-only");

  const founder = byId.get("founder-product");
  assert.equal(founder.costTier, "subagent-swarm");
  assert.equal(founder.loadMode, "reference-only");

  const sp = byId.get("superpowers");
  assert.equal(sp.precedence, "ske-core-wins");
  assert.ok(Array.isArray(sp.conflictsWithCore) && sp.conflictsWithCore.length > 0);
  assert.ok(sp.conflictsWithCore.includes("AGENTS.md"));
});

test("formatSkillPacksList and formatAddReport surface license, cost, and core-conflict warnings", () => {
  const listRes = listSkillPacks(REPO_ROOT, { skeRoot: REPO_ROOT });
  assert.equal(listRes.ok, true);
  const formattedList = formatSkillPacksList(listRes);
  assert.match(formattedList, /CC-BY-4\.0/);
  assert.match(formattedList, /Damir Sokolovsky/);
  assert.match(formattedList, /heavy-paid-audit/);
  assert.match(formattedList, /subagent-swarm/);
  assert.match(formattedList, /core-conflicts \(ske-core-wins\)/);

  const tmp = mkdtempSync(join(tmpdir(), "ske-pr2-add-"));
  try {
    const spDry = spawnSync(process.execPath, [SKE_BIN, "add", "superpowers", tmp, "--dry-run"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(spDry.status, 0, spDry.stderr);
    assert.match(spDry.stdout, /conflictsWithCore:/);
    assert.match(spDry.stdout, /WARNING:/);
    assert.match(spDry.stdout, /ske-core-wins/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const addText = formatAddReport({
    ok: true,
    dryRun: true,
    id: "unslop",
    kind: "skill-pack",
    version: "1.0.0",
    installMode: "local-skill",
    verificationStatus: "first-party-curated",
    targetPath: ".agents/skills/unslop/SKILL.md",
    pinnedCommit: "86c7e48a902b3ebab404a79489efdf16ae068773",
    license: "CC-BY-4.0",
    attributionRequired: "Damir Sokolovsky (@heydamir)",
    loadMode: "lazy-load",
    costTier: "light",
    externalDependencies: ["playwright"],
    warnings: ["Attribution required (CC-BY-4.0): Damir Sokolovsky (@heydamir)"],
  });
  assert.match(addText, /license: CC-BY-4\.0/);
  assert.match(addText, /attributionRequired: Damir Sokolovsky/);
  assert.match(addText, /externalDependencies: playwright/);
});

test("new profiles exist, are listed by ske list, and deepened project-docs keep safe frontmatter", () => {
  const listRes = listSkillPacks(REPO_ROOT, { kind: "project-profile", skeRoot: REPO_ROOT });
  assert.equal(listRes.ok, true);
  const ids = new Set(listRes.profiles.map((p) => p.id));
  assert.ok(ids.has("saas-data-backend"));
  assert.ok(ids.has("high-assurance-polyglot"));

  for (const rel of [
    "templates/project-docs/DATA_MODEL.md",
    "templates/project-docs/API_SPEC.md",
    "templates/project-docs/SECURITY.md",
    "templates/project-docs/OPERATIONS.md",
  ]) {
    const full = join(REPO_ROOT, rel);
    assert.ok(existsSync(full), `missing ${rel}`);
    const content = readFileSync(full, "utf8");
    assert.match(content, /^---\r?\nstatus: DRAFT\r?\ndoc_kind: (core|conditional)\r?\nowner: project\r?\nlast_synced_commit: null\r?\n---/);
  }
});

test("always-loaded core instruction files stay untouched relative to main", () => {
  const coreFiles = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "templates/core-instructions.json"];
  const candidates = ["origin/main", "main"];
  const baseRef = candidates.find((ref) => {
    const check = spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    return check.status === 0;
  });
  if (baseRef) {
    const diff = spawnSync("git", ["diff", baseRef, "--", ...coreFiles], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout, "", `always-loaded core files must have 0 bytes changed vs ${baseRef}`);
  } else {
    // Shallow CI checkouts may only fetch the PR merge commit with no local main ref.
    const status = spawnSync("git", ["status", "--short", "--", ...coreFiles], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.stdout.trim(), "", "always-loaded core files must stay clean in working tree");
    const chk = spawnSync(process.execPath, [SKE_BIN, "check"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(chk.status, 0, chk.stdout + chk.stderr);
    const budgetMatch = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
    assert.ok(budgetMatch, `expected total token budget line in ske check output, got:\n${chk.stdout}`);
    const totalTokens = Number.parseInt(budgetMatch[1], 10);
    assert.ok(totalTokens > 0 && totalTokens <= 1200, `expected 0 < totalTokens <= 1200, got ${totalTokens}`);
  }
});
