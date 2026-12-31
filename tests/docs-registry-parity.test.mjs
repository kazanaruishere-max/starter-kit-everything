// Deterministic, offline parity test locking docs/EXTENSIONS.md, README.md, and
// docs/i18n/id/README.md to docs/registry/{skill-packs,project-profiles}.json,
// plus always-loaded core immutability and token-budget guardrails.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function readText(rel) {
  return readFileSync(join(REPO_ROOT, rel), "utf8");
}

function readJson(rel) {
  return JSON.parse(readText(rel));
}

function stripTicks(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith("`") && trimmed.endsWith("`") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseMarkdownTableAfterHeading(markdown, headingPrefix) {
  const lines = markdown.split(/\r?\n/);
  const headingIdx = lines.findIndex((line) => line.startsWith(headingPrefix));
  assert.ok(headingIdx !== -1, `Heading not found: ${headingPrefix}`);

  let headerIdx = -1;
  for (let i = headingIdx + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith("#")) break;
    if (lines[i].trim().startsWith("|")) {
      headerIdx = i;
      break;
    }
  }
  assert.ok(headerIdx !== -1, `Markdown table not found under heading: ${headingPrefix}`);

  const parseRow = (line) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const headers = parseRow(lines[headerIdx]).map(stripTicks);
  const sepIdx = headerIdx + 1;
  assert.ok(sepIdx < lines.length && lines[sepIdx].includes("---"), `Missing separator row under heading: ${headingPrefix}`);

  const rows = [];
  for (let i = sepIdx + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith("|")) break;
    const cells = parseRow(line);
    assert.equal(cells.length, headers.length, `Column count mismatch in row: ${line}`);
    const row = {};
    for (let c = 0; c < headers.length; c += 1) {
      row[headers[c]] = cells[c];
    }
    rows.push(row);
  }
  return rows;
}

test("skill-packs.json matches docs/EXTENSIONS.md table without drift or ghost rows", () => {
  const catalog = readJson("docs/registry/skill-packs.json");
  const extensionsMd = readText("docs/EXTENSIONS.md");
  const rows = parseMarkdownTableAfterHeading(extensionsMd, "## Initial Curated Catalog (`docs/registry/skill-packs.json`)");

  const registryById = new Map();
  for (const pack of catalog.packs) {
    assert.ok(!registryById.has(pack.id), `Duplicate skill-pack id in registry: ${pack.id}`);
    assert.notEqual(pack.loadMode, "always-loaded", `skill-pack '${pack.id}' must never use loadMode 'always-loaded'`);
    registryById.set(pack.id, pack);
  }

  const docById = new Map();
  for (const row of rows) {
    const id = stripTicks(row.ID);
    assert.ok(!docById.has(id), `Duplicate skill-pack id in docs/EXTENSIONS.md: ${id}`);
    assert.ok(registryById.has(id), `Ghost skill-pack row in docs/EXTENSIONS.md not in registry: ${id}`);
    docById.set(id, row);
  }

  for (const [id, pack] of registryById.entries()) {
    const row = docById.get(id);
    assert.ok(row, `Missing skill-pack row in docs/EXTENSIONS.md for '${id}'`);
    assert.equal(stripTicks(row.Category), pack.category, `Category mismatch for '${id}'`);
    assert.equal(stripTicks(row.Mode), pack.installMode, `Mode mismatch for '${id}'`);
    assert.equal(stripTicks(row.Load), pack.loadMode, `Load mismatch for '${id}'`);
    assert.equal(stripTicks(row.Cost), pack.costTier, `Cost mismatch for '${id}'`);
    assert.equal(stripTicks(row.Provenance), pack.verificationStatus, `Provenance mismatch for '${id}'`);
    assert.equal(stripTicks(row.Trust), pack.trustLevel, `Trust mismatch for '${id}'`);

    const expectedPin = pack.pinnedCommit ? pack.pinnedCommit.slice(0, 7) : "unpinned";
    assert.equal(stripTicks(row.Pin), expectedPin, `Pin mismatch for '${id}'`);
    if (pack.pinnedCommit) {
      assert.ok(extensionsMd.includes(pack.pinnedCommit), `Full pinnedCommit missing in docs/EXTENSIONS.md for '${id}'`);
    }

    const expectedLicense = pack.license ?? "null";
    assert.equal(stripTicks(row.License), expectedLicense, `License mismatch for '${id}'`);

    const expectedIntegrity = pack.integrity ?? "null";
    assert.equal(stripTicks(row.integrity), expectedIntegrity, `integrity mismatch for '${id}'`);

    if (pack.verificationStatus === "first-party-curated") {
      assert.equal(pack.trustLevel, "first-party-verified", `first-party pack '${id}' must use trustLevel 'first-party-verified'`);
      assert.match(String(pack.integrity), /^sha256-[0-9a-f]{64}$/, `first-party pack '${id}' must have a SHA-256 integrity digest`);
      const tplRaw = readText(pack.templateRef).replace(/\r\n/g, "\n");
      const actualDigest = `sha256-${createHash("sha256").update(tplRaw, "utf8").digest("hex")}`;
      assert.equal(pack.integrity, actualDigest, `integrity hash mismatch for '${id}' (${pack.templateRef})`);
    } else {
      assert.equal(pack.trustLevel, "external-unverified", `external pack '${id}' must stay 'external-unverified'`);
      assert.equal(pack.integrity, null, `external pack '${id}' must stay integrity: null`);
    }

    if (pack.sourceUrl) {
      assert.ok(row.sourceUrl.includes(pack.sourceUrl), `Exact sourceUrl missing in docs/EXTENSIONS.md row for '${id}': ${pack.sourceUrl}`);
    } else {
      assert.equal(stripTicks(row.sourceUrl), "null", `Expected sourceUrl 'null' for '${id}'`);
    }

    if (typeof pack.license === "string" && /^CC-BY-/i.test(pack.license)) {
      assert.ok(
        typeof pack.attributionRequired === "string" && pack.attributionRequired.trim().length > 0,
        `CC-BY pack '${id}' must declare non-empty attributionRequired in skill-packs.json`,
      );
    }
    if (pack.attributionRequired) {
      assert.ok(
        extensionsMd.includes(pack.attributionRequired),
        `attributionRequired missing in docs/EXTENSIONS.md for '${id}': ${pack.attributionRequired}`,
      );
    }
  }
});

test("project-profiles.json matches docs/EXTENSIONS.md table without drift or ghost rows", () => {
  const catalog = readJson("docs/registry/project-profiles.json");
  const extensionsMd = readText("docs/EXTENSIONS.md");
  const rows = parseMarkdownTableAfterHeading(extensionsMd, "## Project Profiles (`project-profile` v1)");

  const registryById = new Map();
  for (const profile of catalog.profiles) {
    assert.ok(!registryById.has(profile.id), `Duplicate project-profile id in registry: ${profile.id}`);
    registryById.set(profile.id, profile);
  }

  const docById = new Map();
  for (const row of rows) {
    const id = stripTicks(row.ID);
    assert.ok(!docById.has(id), `Duplicate project-profile id in docs/EXTENSIONS.md: ${id}`);
    assert.ok(registryById.has(id), `Ghost project-profile row in docs/EXTENSIONS.md not in registry: ${id}`);
    docById.set(id, row);
  }

  for (const [id, profile] of registryById.entries()) {
    const row = docById.get(id);
    assert.ok(row, `Missing project-profile row in docs/EXTENSIONS.md for '${id}'`);
    assert.equal(stripTicks(row.Category), profile.category, `Category mismatch for '${id}'`);
    assert.equal(stripTicks(row.Provenance), profile.verificationStatus, `Provenance mismatch for '${id}'`);
    if (profile.sourceUrl) {
      assert.ok(row.sourceUrl.includes(profile.sourceUrl), `Exact sourceUrl missing for '${id}'`);
    } else {
      assert.equal(stripTicks(row.sourceUrl), "null", `Expected sourceUrl 'null' for '${id}'`);
    }
  }
});

test("README.md and docs/i18n/id/README.md match registry pack and profile counts", () => {
  const skillPacks = readJson("docs/registry/skill-packs.json");
  const projectProfiles = readJson("docs/registry/project-profiles.json");
  const packCount = skillPacks.packs.length;
  const profileCount = projectProfiles.profiles.length;

  for (const rel of ["README.md", "docs/i18n/id/README.md"]) {
    const text = readText(rel);
    const packMatches = [...text.matchAll(/\b(\d+)\s+`skill-pack`/g)].map((m) => Number.parseInt(m[1], 10));
    assert.ok(packMatches.length > 0, `${rel} must mention '<count> \`skill-pack\`'`);
    for (const n of packMatches) {
      assert.equal(n, packCount, `${rel} reports ${n} skill-pack(s), registry has ${packCount}`);
    }

    const profileMatches = [...text.matchAll(/\b(\d+)\s+`project-profile`/g)].map((m) => Number.parseInt(m[1], 10));
    assert.ok(profileMatches.length > 0, `${rel} must mention '<count> \`project-profile\`'`);
    for (const n of profileMatches) {
      assert.equal(n, profileCount, `${rel} reports ${n} project-profile(s), registry has ${profileCount}`);
    }

    for (const pack of skillPacks.packs) {
      assert.ok(text.includes(`\`${pack.id}\``), `${rel} is missing skill-pack id '${pack.id}'`);
    }
    for (const profile of projectProfiles.profiles) {
      assert.ok(text.includes(`\`${profile.id}\``), `${rel} is missing project-profile id '${profile.id}'`);
    }
  }
});

test("always-loaded core files stay untouched and token budget stays <= 1200", () => {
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
  }

  const chk = spawnSync(process.execPath, [SKE_BIN, "check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const budgetMatch = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(budgetMatch, `expected total token budget line in ske check output, got:\n${chk.stdout}`);
  const totalTokens = Number.parseInt(budgetMatch[1], 10);
  assert.ok(totalTokens > 0 && totalTokens <= 1200, `expected 0 < totalTokens <= 1200, got ${totalTokens}`);
});

test("evergreen docs avoid brittle hardcoded check/token counts and team CI template is fail-closed", () => {
  for (const rel of ["README.md", "docs/i18n/id/README.md"]) {
    const text = readText(rel);
    assert.ok(text.includes("node scripts/ske.mjs check"), `${rel} must point readers to live 'node scripts/ske.mjs check'`);
    assert.ok(text.includes("<= 1200 / 2000"), `${rel} must document the stable '<= 1200 / 2000' token target`);
    assert.doesNotMatch(text, /\b(?:880|889)\b\s+`?(?:template\s+checks|pemeriksaan\s+template|checks)/i, `${rel} must not hardcode stale check count`);
    assert.doesNotMatch(text, /~11(?:49|50)\s*\/\s*2000/, `${rel} must not hardcode stale always-loaded token count`);
  }

  const teamCi = readText("templates/ci/ske-ci-team.yml");
  assert.doesNotMatch(teamCi, /::warning::[^\n]*SKE_CLI_PATH/, "ske-ci-team.yml must not soft-skip missing SKE_CLI_PATH with ::warning::");
  assert.match(teamCi, /::error::[^\n]*SKE_CLI_PATH/, "ske-ci-team.yml must emit ::error:: when SKE_CLI_PATH is unset or missing");
  assert.match(teamCi, /\bexit 1\b/, "ske-ci-team.yml must exit 1 (fail-closed) when SKE_CLI_PATH is unset or missing");
});

test("README.md and docs/i18n/id/README.md cleanly separate workflow tiers from project profiles", () => {
  const en = readText("README.md");
  const id = readText("docs/i18n/id/README.md");

  assert.match(en, /^###\s+Workflow Tiers\s*\(`--tier`\)/m, "README.md must have a dedicated 'Workflow Tiers (`--tier`)' section");
  assert.match(en, /^###\s+Project Profiles\s*\(`--profile`/m, "README.md must have a dedicated 'Project Profiles (`--profile`...)' section");
  assert.match(id, /^###\s+Tipe Alur Kerja\s*\(`--tier`\)/m, "docs/i18n/id/README.md must have a dedicated 'Tipe Alur Kerja (`--tier`)' section");
  assert.match(id, /^###\s+Tema Proyek\s*\(`--profile`/m, "docs/i18n/id/README.md must have a dedicated 'Tema Proyek (`--profile`...)' section");

  for (const [rel, text] of [["README.md", en], ["docs/i18n/id/README.md", id]]) {
    for (const tier of ["lite", "standard", "strict"]) {
      assert.match(text, new RegExp(`^\\|\\s*\`${tier}\``, "m"), `${rel} tier table must include '${tier}'`);
    }
    assert.match(text, /Security Floor/i, `${rel} must explicitly document the non-negotiable Security Floor`);
    assert.match(text, /external-unverified/, `${rel} must honestly note external-unverified skill packs`);
    assert.match(text, /512 KB/, `${rel} must honestly note the > 512 KB node-regex-fallback limit`);
    assert.match(text, /v0\.2\.0/, `${rel} must note the 8 other language stubs remain v0.2.0`);
  }
});
