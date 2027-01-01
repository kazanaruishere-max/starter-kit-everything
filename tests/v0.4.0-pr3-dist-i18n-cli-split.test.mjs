// PR 3 regression tests: tarball packaging, i18n stub hygiene, ske list trust clarity,
// .gitattributes EOL rules, and isolated scripts/commands/ extraction.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_CLI = join(REPO_ROOT, "scripts", "ske.mjs");
const STUB_LANGS = ["ar", "es", "fr", "hi", "ja", "pt", "ru", "zh-CN"];

function makeTmpDir(prefix = "ske-pr3-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runSke(args, cwd = REPO_ROOT, env = process.env) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8", env });
}

test("PR3 Fix 1: package.json files has no duplicates, ships hooks/pre-commit, and preserves invariants", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.4.1");
  assert.equal(pkg.private, true);
  assert.equal(pkg.license, "MIT");
  assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0);

  const files = pkg.files ?? [];
  assert.equal(new Set(files).size, files.length, "package.json files must not contain exact duplicates");
  assert.ok(files.includes("scripts/"), "scripts/ must be packaged (covers scripts/commands/)");
  assert.ok(!files.includes("scripts/adapters/"), "redundant scripts/adapters/ entry must be removed");
  assert.ok(!files.includes("templates/project-docs/"), "redundant templates/project-docs/ entry must be removed");
  assert.ok(!files.includes("docs/schemas/ske.config.schema.json"), "redundant schema file entry must be removed");
  assert.ok(!files.includes("docs/schemas/adapter-manifest.schema.json"), "redundant schema file entry must be removed");
  assert.ok(files.includes("hooks/pre-commit"), "hooks/pre-commit must be packaged for tarball installs");
  assert.ok(!files.includes("!scripts/intel/benchmark.mjs"), "orphan benchmark.mjs exclusion is removed once orphan file is deleted");
  assert.ok(!existsSync(join(REPO_ROOT, "scripts/intel/benchmark.mjs")), "orphan scripts/intel/benchmark.mjs must stay removed");
});

test("PR3 Fix 2: 8 i18n stub READMEs keep synced_rev v0.2.0 and link to valid current docs", () => {
  for (const lang of STUB_LANGS) {
    const rel = `docs/i18n/${lang}/README.md`;
    const full = join(REPO_ROOT, rel);
    assert.ok(existsSync(full), `missing ${rel}`);
    const content = readFileSync(full, "utf8");
    assert.match(content, /^synced_rev:\s*v0\.2\.0\r?$/m, `${rel} must keep synced_rev: v0.2.0`);
    assert.match(content, /Outdated stub \(`v0\.2\.0`\)/, `${rel} must carry an honest outdated stub notice`);
    assert.ok(content.includes("../../../README.md"), `${rel} must link to root English README.md`);
    assert.ok(content.includes("../id/README.md"), `${rel} must link to ../id/README.md`);
    assert.ok(existsSync(resolve(join(REPO_ROOT, "docs/i18n", lang), "../../../README.md")));
    assert.ok(existsSync(resolve(join(REPO_ROOT, "docs/i18n", lang), "../id/README.md")));
  }

  const rootReadme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
  const idReadme = readFileSync(join(REPO_ROOT, "docs/i18n/id/README.md"), "utf8");
  const expectedProfileCount = JSON.parse(readFileSync(join(REPO_ROOT, "docs/registry/project-profiles.json"), "utf8")).profiles.length;
  assert.match(rootReadme, new RegExp(`\\*\\*${expectedProfileCount} \`project-profile\` items:\\*\\*`));
  assert.match(idReadme, new RegExp(`\\*\\*${expectedProfileCount} \`project-profile\`:\\*\\*`));
});

test("PR3 Fix 3: ske list surfaces Trust column alongside Provenance and .gitattributes covers EOL hygiene", () => {
  const listRes = runSke(["list"]);
  assert.equal(listRes.status, 0, listRes.stderr);
  assert.match(listRes.stdout, /Provenance \| Trust \| Installed/);
  for (const id of ["unslop", "karpathy-engineering", "security-audit", "founder-product"]) {
    const line = listRes.stdout.split(/\r?\n/).find((l) => l.startsWith(`${id} |`));
    assert.ok(line, `missing pack row for ${id}`);
    assert.match(line, /\| first-party-verified \|/, `${id} row must explicitly show first-party-verified trust`);
  }
  for (const id of ["superpowers", "ecc"]) {
    const line = listRes.stdout.split(/\r?\n/).find((l) => l.startsWith(`${id} |`));
    assert.ok(line, `missing pack row for ${id}`);
    assert.match(line, /\| external-unverified \|/, `${id} row must explicitly show external-unverified trust`);
  }

  const jsonRes = runSke(["list", "--json"]);
  assert.equal(jsonRes.status, 0, jsonRes.stderr);
  const parsed = JSON.parse(jsonRes.stdout);
  const expectedProfileCount = JSON.parse(readFileSync(join(REPO_ROOT, "docs/registry/project-profiles.json"), "utf8")).profiles.length;
  assert.equal(parsed.packs.length, 6);
  assert.equal(parsed.profiles.length, expectedProfileCount);
  for (const p of parsed.packs) {
    assert.ok(typeof p.trustLevel === "string" && p.trustLevel.length > 0, `missing trustLevel for ${p.id}`);
  }

  const attrs = readFileSync(join(REPO_ROOT, ".gitattributes"), "utf8");
  assert.match(attrs, /templates\/\*\*\/\*\.md\s+text\s+eol=lf/);
  assert.match(attrs, /hooks\/\*\s+text\s+eol=lf/);
  assert.match(attrs, /\*\.ps1\s+text\s+eol=crlf/);
  assert.match(attrs, /\*\.cmd\s+text\s+eol=crlf/);
  assert.match(attrs, /\*\.bat\s+text\s+eol=crlf/);
});

test("PR3 Fix 4: extracted scripts/commands handlers preserve secret-scan and hooks contracts", () => {
  assert.ok(existsSync(join(REPO_ROOT, "scripts/commands/secret-scan.mjs")));
  assert.ok(existsSync(join(REPO_ROOT, "scripts/commands/hooks.mjs")));

  const tmp = makeTmpDir("ske-pr3-cmd-");
  try {
    writeFileSync(join(tmp, "clean.js"), "export const ok = true;\n", "utf8");
    const envNoGitleaks = { ...process.env, PATH: "" };
    const cleanRes = runSke(["secret-scan", tmp, "--json"], REPO_ROOT, envNoGitleaks);
    assert.equal(cleanRes.status, 0, cleanRes.stdout + cleanRes.stderr);
    assert.equal(cleanRes.stderr.length, 0, "secret-scan --json must write 0 bytes to stderr");
    const cleanJson = JSON.parse(cleanRes.stdout);
    assert.equal(cleanJson.ok, true);
    assert.equal(cleanJson.schemaVersion, 1);
    assert.ok(Array.isArray(cleanJson.warnings));
    assert.ok(Array.isArray(cleanJson.errors));

    // Dynamically assemble a synthetic secret token so gitleaks does not flag this test file.
    const synthToken = ["ghp", "A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8"].join("_");
    writeFileSync(join(tmp, "leak.js"), `const k = "${synthToken}";\n`, "utf8");
    const leakRes = runSke(["secret-scan", tmp, "--json"], REPO_ROOT, envNoGitleaks);
    assert.equal(leakRes.status, 1, "extracted secret-scan must still exit 1 on finding");
    assert.equal(leakRes.stderr.length, 0, "secret-scan --json must write 0 bytes to stderr even on finding");
    assert.ok(!leakRes.stdout.includes(synthToken), "synthetic secret must be redacted");

    const hooksRes = runSke(["hooks", tmp]);
    assert.equal(hooksRes.status, 0, hooksRes.stderr);
    assert.match(hooksRes.stdout, /^hooks: core\.hooksPath=/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("PR3 guardrail: always-loaded core instruction files stay untouched", () => {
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
    const status = spawnSync("git", ["status", "--short", "--", ...coreFiles], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.stdout.trim(), "", "always-loaded core files must stay clean");
  }
});
