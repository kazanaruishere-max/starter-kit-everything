import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import {
  listCanonicalSkills,
  loadRegistry,
  REGISTRY_PATH,
  SCHEMA_PATH,
  validateCapability,
} from "../scripts/registry.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function validEntry(overrides = {}) {
  return {
    id: "sample-skill",
    version: "1.0.0",
    category: "development",
    description: "Sample capability for unit tests.",
    inputs: ["task packet"],
    outputs: ["verified diff"],
    permissions: { filesystem: "read", shell: "none" },
    verification: { required: true },
    source: ".agents/skills/sample-skill/SKILL.md",
    ...overrides,
  };
}

test("capability.schema.json is valid JSON Schema Draft 2020-12 with required contract fields", () => {
  const schema = JSON.parse(readFileSync(join(REPO_ROOT, SCHEMA_PATH), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.additionalProperties, false);
  for (const field of [
    "id",
    "version",
    "category",
    "description",
    "inputs",
    "outputs",
    "permissions",
    "verification",
    "source",
  ]) {
    assert.ok(schema.required.includes(field), `schema missing required field '${field}'`);
  }
  assert.deepEqual(schema.properties.category.enum, [
    "research",
    "architecture",
    "development",
    "debugging",
    "testing",
    "security",
    "operations",
    "quality",
  ]);
});

test("validateCapability passes valid entries and fails fast on incomplete or invalid metadata", () => {
  assert.equal(validateCapability(validEntry()).ok, true);

  const missingField = validEntry();
  delete missingField.description;
  const r1 = validateCapability(missingField);
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes("description")));

  const badCategory = validEntry({ category: "magic" });
  const r2 = validateCapability(badCategory);
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes("category")));

  const badPerm = validEntry({ permissions: { filesystem: "admin", shell: "none" } });
  const r3 = validateCapability(badPerm);
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes("permissions.filesystem")));

  const mismatchedSource = validEntry({ source: ".agents/skills/other/SKILL.md" });
  const r4 = validateCapability(mismatchedSource);
  assert.equal(r4.ok, false);
  assert.ok(r4.errors.some((e) => e.includes("must match capability id")));

  const extraProp = validEntry({ unexpected: true });
  const r5 = validateCapability(extraProp);
  assert.equal(r5.ok, false);
  assert.ok(r5.errors.some((e) => e.includes("unexpected")));
});

test("all canonical skills in .agents/skills/ are registered without orphans or broken paths", () => {
  const canonicalSkills = listCanonicalSkills(REPO_ROOT);
  assert.ok(canonicalSkills.length > 0, "expected canonical skills under .agents/skills/");

  const result = loadRegistry(REPO_ROOT);
  assert.equal(result.ok, true, `registry errors: ${result.errors.join("; ")}`);

  const registeredIds = result.capabilities.map((c) => c.id);
  assert.deepEqual(registeredIds, canonicalSkills);
});

test("loadRegistry detects orphan skill folders and broken source paths", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ske-registry-test-"));
  try {
    mkdirSync(join(tmp, ".agents/skills/registered"), { recursive: true });
    mkdirSync(join(tmp, ".agents/skills/orphan"), { recursive: true });
    writeFileSync(join(tmp, ".agents/skills/registered/SKILL.md"), "---\nname: registered\ndescription: ok\n---\n");
    writeFileSync(join(tmp, ".agents/skills/orphan/SKILL.md"), "---\nname: orphan\ndescription: orphan\n---\n");
    mkdirSync(join(tmp, "docs/registry"), { recursive: true });
    writeFileSync(join(tmp, REGISTRY_PATH), JSON.stringify({
      schema: SCHEMA_PATH,
      version: 1,
      capabilities: [
        validEntry({ id: "registered", source: ".agents/skills/registered/SKILL.md" }),
        validEntry({ id: "ghost", source: ".agents/skills/ghost/SKILL.md" }),
      ],
    }, null, 2));

    const res = loadRegistry(tmp);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("orphan")));
    assert.ok(res.errors.some((e) => e.includes("ghost")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI 'ske.mjs capabilities --json' returns deterministic output", () => {
  const run1 = spawnSync(process.execPath, [SKE_CLI, "capabilities", "--json"], { encoding: "utf8" });
  const run2 = spawnSync(process.execPath, [SKE_CLI, "capabilities", "--json"], { encoding: "utf8" });
  assert.equal(run1.status, 0, run1.stderr);
  assert.equal(run2.status, 0, run2.stderr);
  assert.equal(run1.stdout, run2.stdout, "JSON output must be deterministic across runs");

  const parsed = JSON.parse(run1.stdout);
  assert.equal(parsed.schema, SCHEMA_PATH);
  assert.equal(parsed.count, parsed.capabilities.length);
  assert.ok(parsed.count >= 8);
});
