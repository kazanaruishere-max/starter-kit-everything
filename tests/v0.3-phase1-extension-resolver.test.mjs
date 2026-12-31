import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CONDITION_CODES,
  formatResolverBlocker,
  parseRange,
  parseSemver,
  resolveExtensionPlan,
  satisfiesRange,
  validateExtensionManifest,
} from "../scripts/extension-resolver.mjs";
import {
  acquireExtensionsLock,
  addSkillPack,
  EXTENSION_MANIFESTS_DIR_REL,
  EXTENSIONS_LOCK_REL,
  EXTENSIONS_STATE_REL,
  PROJECT_PROFILES_CATALOG_REL,
  releaseExtensionsLock,
  SKILL_PACKS_CATALOG_REL,
  validateExtensionManifestsCatalog,
  validateInstalledExtensionsGraph,
} from "../scripts/extensions.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTempDir(prefix = "ske-v03-p1-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function makeManifest(id, version = "1.0.0", extra = {}) {
  return {
    schemaVersion: 1,
    id,
    version,
    type: "skill-pack",
    requires: [],
    conflictsWith: [],
    ...extra,
  };
}

function setupFakeSke(packs = [], profiles = []) {
  const fakeSke = makeTempDir("ske-v03-cat-");
  mkdirSync(join(fakeSke, "docs", "registry"), { recursive: true });
  mkdirSync(join(fakeSke, ...EXTENSION_MANIFESTS_DIR_REL.split("/")), { recursive: true });

  const catalogPacks = [];
  for (const p of packs) {
    const tplRel = `templates/skill-packs/${p.id}/SKILL.md`;
    const tplFull = join(fakeSke, ...tplRel.split("/"));
    mkdirSync(join(tplFull, ".."), { recursive: true });
    writeFileSync(tplFull, `# ${p.id}@${p.version}\n`, "utf8");

    const m = makeManifest(p.id, p.version, {
      type: "skill-pack",
      requires: p.requires ?? [],
      conflictsWith: p.conflictsWith ?? [],
    });
    writeFileSync(
      join(fakeSke, ...EXTENSION_MANIFESTS_DIR_REL.split("/"), `${p.id}.json`),
      `${JSON.stringify(m, null, 2)}\n`,
      "utf8",
    );

    catalogPacks.push({
      id: p.id,
      version: p.version,
      kind: "skill-pack",
      category: "quality",
      summary: `Test pack ${p.id}`,
      installMode: "local-skill",
      recommendedProfiles: ["standard"],
      conflictsWith: [],
      verificationStatus: "first-party-curated",
      sourceUrl: null,
      manifestRef: `scripts/adapters/manifests/packs/${p.id}.json`,
      templateRef: tplRel,
      targetPath: p.targetPath ?? `.agents/skills/${p.id}/SKILL.md`,
    });
  }

  writeFileSync(
    join(fakeSke, SKILL_PACKS_CATALOG_REL),
    JSON.stringify({ catalogVersion: 1, contractVersion: 1, packs: catalogPacks }, null, 2),
    "utf8",
  );
  writeFileSync(
    join(fakeSke, PROJECT_PROFILES_CATALOG_REL),
    JSON.stringify({ catalogVersion: 1, contractVersion: 1, profiles }, null, 2),
    "utf8",
  );
  return fakeSke;
}

function initProjectDir() {
  const dir = makeTempDir("ske-v03-proj-");
  const initRes = runSke(["init", dir, "--profile", "hackathon", "--mode", "local"]);
  assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
  return dir;
}

test("1. transitive requires installs A -> B -> C in topological order and passes ske check", () => {
  const fakeSke = setupFakeSke([
    { id: "ext-a", version: "1.0.0", requires: [{ id: "ext-b", range: "^1.0.0" }] },
    { id: "ext-b", version: "1.2.0", requires: [{ id: "ext-c", range: ">=1.0.0 <2.0.0" }] },
    { id: "ext-c", version: "1.5.0" },
  ]);
  const proj = initProjectDir();
  try {
    const res = addSkillPack(proj, "ext-a", { skeRoot: fakeSke });
    assert.equal(res.ok, true, res.error);
    assert.deepEqual(res.installOrder, ["ext-c", "ext-b", "ext-a"]);
    assert.equal(existsSync(join(proj, ".agents/skills/ext-a/SKILL.md")), true);
    assert.equal(existsSync(join(proj, ".agents/skills/ext-b/SKILL.md")), true);
    assert.equal(existsSync(join(proj, ".agents/skills/ext-c/SKILL.md")), true);

    const graphCheck = validateInstalledExtensionsGraph(proj, { skeRoot: fakeSke });
    assert.equal(graphCheck.ok, true, graphCheck.errors.join("; "));
    assert.equal(graphCheck.count, 3);
  } finally {
    rmSync(fakeSke, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  }
});

test("2. transitive conflict blocks A when A requires B and B conflicts with installed C", () => {
  const fakeSke = setupFakeSke([
    { id: "ext-a", version: "1.0.0", requires: [{ id: "ext-b", range: "^1.0.0" }] },
    {
      id: "ext-b",
      version: "1.0.0",
      conflictsWith: [{ id: "ext-c", reason: "Mutually exclusive runtime adapter" }],
    },
    { id: "ext-c", version: "1.0.0" },
  ]);
  const proj = initProjectDir();
  try {
    assert.equal(addSkillPack(proj, "ext-c", { skeRoot: fakeSke }).ok, true);
    const beforeState = readFileSync(join(proj, EXTENSIONS_STATE_REL), "utf8");

    const blocked = addSkillPack(proj, "ext-a", { skeRoot: fakeSke });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, CONDITION_CODES.CONFLICT);
    assert.equal(blocked.modified, false);
    assert.match(blocked.error, /Code: CONFLICT/);
    assert.match(blocked.error, /No files were modified\./);

    assert.equal(existsSync(join(proj, ".agents/skills/ext-a/SKILL.md")), false);
    assert.equal(existsSync(join(proj, ".agents/skills/ext-b/SKILL.md")), false);
    assert.equal(readFileSync(join(proj, EXTENSIONS_STATE_REL), "utf8"), beforeState);
  } finally {
    rmSync(fakeSke, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  }
});

test("3. asymmetric bidirectional conflict blocks in both installation orders", () => {
  const catalog = [
    makeManifest("alpha", "1.0.0", {
      conflictsWith: [{ id: "beta", reason: "Alpha cannot coexist with Beta" }],
    }),
    makeManifest("beta", "1.0.0"),
  ];

  const order1 = resolveExtensionPlan({
    requested: ["beta"],
    installed: [catalog[0]],
    catalog,
  });
  assert.equal(order1.ok, false);
  assert.equal(order1.code, CONDITION_CODES.CONFLICT);
  assert.equal(order1.modified, false);

  const order2 = resolveExtensionPlan({
    requested: ["alpha"],
    installed: [catalog[1]],
    catalog,
  });
  assert.equal(order2.ok, false);
  assert.equal(order2.code, CONDITION_CODES.CONFLICT);
  assert.equal(order2.modified, false);

  const text = formatResolverBlocker(order2.blocker);
  assert.match(text, /BLOCKED: Extension conflict/);
  assert.match(text, /Code: CONFLICT/);
  assert.match(text, /Requested: alpha@1\.0\.0/);
  assert.match(text, /Installed: beta@1\.0\.0/);
  assert.match(text, /No files were modified\./);
});

test("4. cycle detection catches 2-node and 3-node cycles with CYCLE_DETECTED", () => {
  const cycle2 = [
    makeManifest("ext-a", "1.0.0", { requires: [{ id: "ext-b", range: "^1.0.0" }] }),
    makeManifest("ext-b", "1.0.0", { requires: [{ id: "ext-a", range: "^1.0.0" }] }),
  ];
  const r2 = resolveExtensionPlan({ requested: ["ext-a"], installed: [], catalog: cycle2 });
  assert.equal(r2.ok, false);
  assert.equal(r2.code, CONDITION_CODES.CYCLE_DETECTED);
  assert.match(r2.blocker.reason, /ext-a -> ext-b -> ext-a/);

  const cycle3 = [
    makeManifest("ext-a", "1.0.0", { requires: [{ id: "ext-b", range: "^1.0.0" }] }),
    makeManifest("ext-b", "1.0.0", { requires: [{ id: "ext-c", range: "^1.0.0" }] }),
    makeManifest("ext-c", "1.0.0", { requires: [{ id: "ext-a", range: "^1.0.0" }] }),
  ];
  const r3 = resolveExtensionPlan({ requested: ["ext-a"], installed: [], catalog: cycle3 });
  assert.equal(r3.ok, false);
  assert.equal(r3.code, CONDITION_CODES.CYCLE_DETECTED);
  assert.match(r3.blocker.reason, /ext-a -> ext-b -> ext-c -> ext-a/);
});

test("5. MISSING_REQUIREMENT fails closed when dependency is absent from installed and catalog", () => {
  const catalog = [
    makeManifest("ext-a", "1.0.0", { requires: [{ id: "ghost-dep", range: "^1.0.0" }] }),
  ];
  const res = resolveExtensionPlan({ requested: ["ext-a"], installed: [], catalog });
  assert.equal(res.ok, false);
  assert.equal(res.code, CONDITION_CODES.MISSING_REQUIREMENT);
  assert.match(res.blocker.reason, /ghost-dep/);
  assert.equal(res.modified, false);
});

test("6. SemVer matcher covers exact, caret (^1, ^0.2.3, ^0.0.3), tilde, comparators, and breaking upgrades", () => {
  assert.equal(satisfiesRange("1.2.3", "1.2.3").match, true);
  assert.equal(satisfiesRange("1.2.4", "1.2.3").match, false);

  assert.equal(satisfiesRange("1.9.9", "^1.0.0").match, true);
  assert.equal(satisfiesRange("2.0.0", "^1.0.0").match, false);

  assert.equal(satisfiesRange("0.2.9", "^0.2.3").match, true);
  assert.equal(satisfiesRange("0.3.0", "^0.2.3").match, false);
  assert.equal(satisfiesRange("0.2.2", "^0.2.3").match, false);

  assert.equal(satisfiesRange("0.0.3", "^0.0.3").match, true);
  assert.equal(satisfiesRange("0.0.4", "^0.0.3").match, false);

  assert.equal(satisfiesRange("1.2.9", "~1.2.3").match, true);
  assert.equal(satisfiesRange("1.3.0", "~1.2.3").match, false);

  assert.equal(satisfiesRange("1.5.0", ">=1.0.0 <2.0.0").match, true);
  assert.equal(satisfiesRange("2.0.0", ">=1.0.0 <2.0.0").match, false);

  assert.equal(parseSemver("1.2").ok, false);
  assert.equal(parseSemver("01.2.3").ok, false);
  assert.equal(parseRange("^bad").ok, false);

  // Breaking upgrade: A requires B ^1.0.0; upgrading B to 2.0.0 must be rejected.
  const installed = [
    makeManifest("ext-a", "1.0.0", { requires: [{ id: "ext-b", range: "^1.0.0" }] }),
    makeManifest("ext-b", "1.4.0"),
  ];
  const catalog = [
    makeManifest("ext-a", "1.0.0", { requires: [{ id: "ext-b", range: "^1.0.0" }] }),
    makeManifest("ext-b", "2.0.0"),
  ];
  const upgradeRes = resolveExtensionPlan({ requested: ["ext-b"], installed, catalog });
  assert.equal(upgradeRes.ok, false);
  assert.equal(upgradeRes.code, CONDITION_CODES.INCOMPATIBLE_VERSION);
  assert.equal(upgradeRes.modified, false);
  assert.match(upgradeRes.blocker.reason, /ext-a@1\.0\.0/);
  assert.match(upgradeRes.blocker.reason, /\^1\.0\.0/);
  assert.match(upgradeRes.blocker.reason, /2\.0\.0/);
});

test("7. INVALID_MANIFEST rejects unknown keys, bad schemaVersion, malformed semver/range, and duplicate IDs", () => {
  assert.equal(validateExtensionManifest(makeManifest("ok-ext", "1.0.0")).ok, true);

  const badSchema = validateExtensionManifest({ ...makeManifest("a"), schemaVersion: 2 });
  assert.equal(badSchema.ok, false);
  assert.equal(badSchema.code, CONDITION_CODES.INVALID_MANIFEST);

  const extraKey = validateExtensionManifest({ ...makeManifest("a"), unknownField: true });
  assert.equal(extraKey.ok, false);
  assert.match(extraKey.errors[0], /unknown property/i);

  const badVersion = validateExtensionManifest(makeManifest("a", "1.0"));
  assert.equal(badVersion.ok, false);

  const badRange = validateExtensionManifest(
    makeManifest("a", "1.0.0", { requires: [{ id: "b", range: ">>=1.0.0" }] }),
  );
  assert.equal(badRange.ok, false);

  const dupRes = resolveExtensionPlan({
    requested: [],
    installed: [],
    catalog: [makeManifest("dup", "1.0.0"), makeManifest("dup", "2.0.0")],
  });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.code, CONDITION_CODES.INVALID_MANIFEST);

  // Corrupt JSON manifest in fake catalog fails closed.
  const fakeSke = setupFakeSke([{ id: "good", version: "1.0.0" }]);
  try {
    writeFileSync(
      join(fakeSke, ...EXTENSION_MANIFESTS_DIR_REL.split("/"), "broken.json"),
      "{not-json",
      "utf8",
    );
    const catCheck = validateExtensionManifestsCatalog(fakeSke);
    assert.equal(catCheck.ok, false);
    assert.ok(catCheck.errors.some((e) => e.includes(CONDITION_CODES.INVALID_MANIFEST)));
  } finally {
    rmSync(fakeSke, { recursive: true, force: true });
  }
});

test("8. transactional rollback leaves no partial files when mid-commit write fails", () => {
  const fakeSke = setupFakeSke([
    { id: "ext-first", version: "1.0.0", targetPath: ".agents/skills/ext-first/SKILL.md" },
    {
      id: "ext-second",
      version: "1.0.0",
      requires: [{ id: "ext-first", range: "^1.0.0" }],
      targetPath: ".agents/skills/blocked-parent/SKILL.md",
    },
  ]);
  const proj = initProjectDir();
  try {
    // Create a regular file where ext-second's parent directory needs to be created.
    // writeFileAtomic(ext-first) succeeds, then mkdirSync for ext-second throws -> rollback must remove ext-first.
    mkdirSync(join(proj, ".agents/skills"), { recursive: true });
    writeFileSync(join(proj, ".agents/skills/blocked-parent"), "not-a-directory", "utf8");

    const res = addSkillPack(proj, "ext-second", { skeRoot: fakeSke });
    assert.equal(res.ok, false);
    assert.equal(res.code, "IO_ROLLBACK");
    assert.equal(res.modified, false);

    assert.equal(existsSync(join(proj, ".agents/skills/ext-first/SKILL.md")), false);
    assert.equal(existsSync(join(proj, EXTENSIONS_STATE_REL)), false);
  } finally {
    rmSync(fakeSke, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  }
});

test("9. atomic concurrency lock fails closed with LOCK_BUSY without corrupting state", () => {
  const proj = initProjectDir();
  try {
    const lock1 = acquireExtensionsLock(proj);
    assert.equal(lock1.ok, true);
    assert.equal(existsSync(join(proj, EXTENSIONS_LOCK_REL)), true);

    const concurrent = addSkillPack(proj, "unslop");
    assert.equal(concurrent.ok, false);
    assert.equal(concurrent.code, CONDITION_CODES.LOCK_BUSY);
    assert.equal(concurrent.modified, false);
    assert.match(concurrent.error, /LOCK_BUSY/);
    assert.match(concurrent.error, /No files were modified\./);

    // Wrong token cannot release another holder's lock.
    releaseExtensionsLock(proj, "wrong-token");
    assert.equal(existsSync(join(proj, EXTENSIONS_LOCK_REL)), true);

    // Matching token releases cleanly.
    releaseExtensionsLock(proj, lock1.token);
    assert.equal(existsSync(join(proj, EXTENSIONS_LOCK_REL)), false);

    // Now ske add succeeds.
    const okRes = addSkillPack(proj, "unslop");
    assert.equal(okRes.ok, true, okRes.error);
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
});

test("10. ske check validates template manifests and catches tampered project extension state", () => {
  const tplCheck = runSke(["check"]);
  assert.equal(tplCheck.status, 0, tplCheck.stdout + tplCheck.stderr);
  assert.match(tplCheck.stdout, /extension-manifests: \d+ schemaVersion:1 manifest\(s\) valid/);

  const proj = initProjectDir();
  try {
    assert.equal(runSke(["add", "unslop", proj], proj).status, 0);
    const okProj = runSke(["check", proj], proj);
    assert.equal(okProj.status, 0, okProj.stdout + okProj.stderr);

    // Tamper state to introduce an asymmetric conflict.
    const statePath = join(proj, EXTENSIONS_STATE_REL);
    const state = JSON.parse(readFileSync(statePath, "utf8"));
    state.installed.unslop.manifest.conflictsWith = [{ id: "fake-other", reason: "Injected conflict" }];
    state.installed["fake-other"] = {
      id: "fake-other",
      version: "1.0.0",
      kind: "skill-pack",
      manifest: makeManifest("fake-other", "1.0.0"),
      files: [{ path: ".agents/skills/fake-other/SKILL.md", sha256: "abc" }],
    };
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

    const badProj = runSke(["check", proj], proj);
    assert.notEqual(badProj.status, 0);
    assert.match(badProj.stdout, /CONFLICT/);
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
});

test("11. npm pack --dry-run includes extension-resolver.mjs, docs/references/, and docs/schemas/", () => {
  const pack = spawnSync("npm", ["pack", "--dry-run"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  assert.equal(pack.status, 0, pack.stderr || pack.stdout);
  const out = `${pack.stdout}\n${pack.stderr}`;
  assert.match(out, /scripts\/extension-resolver\.mjs/);
  assert.match(out, /scripts\/adapters\/manifests\/extensions\/unslop\.json/);
  assert.match(out, /docs\/references\/extension-resolution\.md/);
  assert.match(out, /docs\/schemas\/extension-manifest\.schema\.json/);
});

test("12. always-loaded token budget remains <= 2000 and does not exceed v0.2.0 baseline (1650)", () => {
  const alwaysLoaded = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const rel of alwaysLoaded) {
    total += Math.round(readFileSync(join(REPO_ROOT, rel), "utf8").length / 4);
  }
  assert.ok(total <= 2000, `Always-loaded tokens ${total} exceed invariant 2000`);
  assert.ok(total <= 1650, `Always-loaded tokens ${total} exceed baseline 1650`);
});
