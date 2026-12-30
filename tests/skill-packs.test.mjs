import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  addSkillPack,
  EXTENSIONS_STATE_REL,
  loadSkillPackCatalog,
  SKILL_PACKS_CATALOG_REL,
  validateSkillPackCatalog,
} from "../scripts/extensions.mjs";
import { MANIFEST_REL } from "../scripts/init.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function makeTempDir(prefix = "ske-packs-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function gitInit(dir) {
  const init = spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: dir });
}

test("catalog, skill-pack manifests, templates, and provenance are valid", () => {
  const validation = validateSkillPackCatalog(REPO_ROOT);
  assert.equal(validation.ok, true, validation.errors.join("\n"));
  assert.equal(validation.count, 6);

  const cat = loadSkillPackCatalog(REPO_ROOT);
  assert.equal(cat.ok, true);
  const byId = new Map(cat.packs.map((p) => [p.id, p]));
  assert.deepEqual(
    Array.from(byId.keys()).sort(),
    ["ecc", "founder-product", "karpathy-engineering", "security-audit", "superpowers", "unslop"],
  );

  // Strict provenance honesty checks (v0.4.0 PR 2 external source metadata)
  assert.equal(byId.get("ecc").verificationStatus, "external-reference");
  assert.equal(byId.get("ecc").sourceUrl, "https://github.com/affaan-m/ECC");
  assert.equal(byId.get("superpowers").verificationStatus, "external-unverified");
  assert.equal(byId.get("superpowers").sourceUrl, "https://github.com/obra/superpowers");
  assert.equal(byId.get("unslop").sourceUrl, "https://github.com/heydamir/unslop");
  assert.equal(byId.get("unslop").license, "CC-BY-4.0");
  assert.equal(byId.get("karpathy-engineering").sourceUrl, "https://github.com/multica-ai/andrej-karpathy-skills");
  assert.equal(byId.get("security-audit").sourceUrl, "https://github.com/cloudflare/security-audit-skill");
  assert.equal(byId.get("founder-product").sourceUrl, "https://github.com/Jakeschincariol/founder-skill");
  for (const id of ["unslop", "karpathy-engineering", "security-audit", "founder-product"]) {
    assert.equal(byId.get(id).verificationStatus, "first-party-curated");
    assert.equal(byId.get(id).installMode, "local-skill");
  }
});

test("ske list works globally outside any initialized project and supports filters", () => {
  const dir = makeTempDir();
  try {
    const allRes = runSke(["list", dir, "--json"], dir);
    assert.equal(allRes.status, 0, allRes.stderr);
    const allJson = JSON.parse(allRes.stdout);
    assert.equal(allJson.ok, true);
    assert.equal(allJson.total, 6);
    assert.ok(allJson.packs.every((p) => p.installed === false));

    const catRes = runSke(["list", dir, "--category", "quality", "--json"], dir);
    assert.equal(catRes.status, 0, catRes.stderr);
    const catJson = JSON.parse(catRes.stdout);
    assert.equal(catJson.total, 1);
    assert.equal(catJson.packs[0].id, "unslop");

    const instRes = runSke(["list", dir, "--installed", "--json"], dir);
    assert.equal(instRes.status, 0, instRes.stderr);
    assert.equal(JSON.parse(instRes.stdout).total, 0);

    const badCat = runSke(["list", dir, "--category", "nope"], dir);
    assert.equal(badCat.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ske add/remove lifecycle in --mode local keeps .gitignore untouched, git status clean, and ske check passing", () => {
  const dir = makeTempDir();
  try {
    gitInit(dir);
    writeFileSync(join(dir, ".gitignore"), "node_modules/\n", "utf8");
    spawnSync("git", ["add", ".gitignore"], { cwd: dir });
    spawnSync("git", ["commit", "-q", "-m", "chore: initial"], { cwd: dir });

    const initRes = runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir);
    assert.equal(initRes.status, 0, initRes.stderr);

    // dry-run must not write any files
    const dryAdd = runSke(["add", "unslop", dir, "--dry-run", "--json"], dir);
    assert.equal(dryAdd.status, 0, dryAdd.stderr);
    assert.equal(JSON.parse(dryAdd.stdout).dryRun, true);
    assert.equal(existsSync(join(dir, ".agents", "skills", "unslop", "SKILL.md")), false);
    assert.equal(existsSync(join(dir, EXTENSIONS_STATE_REL)), false);

    // install unslop and karpathy-engineering
    assert.equal(runSke(["add", "unslop", dir], dir).status, 0);
    assert.equal(runSke(["add", "karpathy-engineering", dir], dir).status, 0);
    assert.equal(existsSync(join(dir, ".agents", "skills", "unslop", "SKILL.md")), true);
    assert.equal(existsSync(join(dir, ".agents", "skills", "karpathy-engineering", "SKILL.md")), true);

    const extState = JSON.parse(readFileSync(join(dir, EXTENSIONS_STATE_REL), "utf8"));
    assert.ok(extState.installed.unslop);
    assert.ok(extState.installed["karpathy-engineering"]);

    const mm = JSON.parse(readFileSync(join(dir, MANIFEST_REL), "utf8"));
    assert.equal(mm.files[".agents/skills/unslop/SKILL.md"].managedBy, "ske-extension");
    assert.equal(mm.files[".agents/skills/unslop/SKILL.md"].ownership, "operator-owned");

    // .git/info/exclude updated, .gitignore untouched, git status clean
    const excludeText = readFileSync(join(dir, ".git", "info", "exclude"), "utf8");
    assert.ok(excludeText.includes(".agents/skills/unslop/SKILL.md"));
    assert.ok(excludeText.includes(".agents/skills/karpathy-engineering/SKILL.md"));
    assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "node_modules/\n");
    const status = spawnSync("git", ["status", "--short"], { cwd: dir, encoding: "utf8" });
    assert.equal(status.stdout.trim(), "");

    // ske check passes and list --installed shows 2
    const chk = runSke(["check", dir], dir);
    assert.equal(chk.status, 0, chk.stdout + chk.stderr);
    const listInst = JSON.parse(runSke(["list", dir, "--installed", "--json"], dir).stdout);
    assert.equal(listInst.total, 2);

    // dry-run remove must not delete file
    const dryRem = runSke(["remove", "unslop", dir, "--dry-run"], dir);
    assert.equal(dryRem.status, 0, dryRem.stderr);
    assert.equal(existsSync(join(dir, ".agents", "skills", "unslop", "SKILL.md")), true);

    // remove unslop cleanly
    const rem = runSke(["remove", "unslop", dir], dir);
    assert.equal(rem.status, 0, rem.stderr);
    assert.equal(existsSync(join(dir, ".agents", "skills", "unslop", "SKILL.md")), false);
    assert.equal(existsSync(join(dir, ".agents", "skills", "karpathy-engineering", "SKILL.md")), true);

    const excludeAfter = readFileSync(join(dir, ".git", "info", "exclude"), "utf8");
    assert.ok(!excludeAfter.includes(".agents/skills/unslop/SKILL.md"));
    assert.ok(excludeAfter.includes(".agents/skills/karpathy-engineering/SKILL.md"));

    const chkAfter = runSke(["check", dir], dir);
    assert.equal(chkAfter.status, 0, chkAfter.stdout + chkAfter.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ske add in --mode team keeps runtime state ignored and pack files committable", () => {
  const dir = makeTempDir();
  try {
    gitInit(dir);
    assert.equal(runSke(["init", dir, "--mode", "team", "--profile", "standard"], dir).status, 0);
    assert.equal(runSke(["add", "unslop", dir], dir).status, 0);

    const gitignore = readFileSync(join(dir, ".gitignore"), "utf8");
    assert.ok(gitignore.includes(".ske/"));
    assert.ok(!gitignore.includes(".agents/skills/unslop"));

    const ignoredState = spawnSync("git", ["check-ignore", "-q", EXTENSIONS_STATE_REL], { cwd: dir });
    assert.equal(ignoredState.status, 0, "runtime extensions.json must stay ignored in team mode");
    const ignoredPack = spawnSync("git", ["check-ignore", "-q", ".agents/skills/unslop/SKILL.md"], { cwd: dir });
    assert.notEqual(ignoredPack.status, 0, "pack file must remain committable in team mode");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("external-guide packs install offline with honest provenance and no network fetch", () => {
  const dir = makeTempDir();
  try {
    gitInit(dir);
    assert.equal(runSke(["init", dir, "--mode", "local", "--profile", "standard"], dir).status, 0);
    const sp = runSke(["add", "superpowers", dir, "--json"], dir);
    assert.equal(sp.status, 0, sp.stderr);
    const spJson = JSON.parse(sp.stdout);
    assert.equal(spJson.verificationStatus, "external-unverified");
    assert.equal(spJson.sourceUrl, "https://github.com/obra/superpowers");
    assert.equal(spJson.offlineOnly, true);

    const ecc = runSke(["add", "ecc", dir, "--json"], dir);
    assert.equal(ecc.status, 0, ecc.stderr);
    const eccJson = JSON.parse(ecc.stdout);
    assert.equal(eccJson.verificationStatus, "external-reference");
    assert.equal(eccJson.sourceUrl, "https://github.com/affaan-m/ECC");
    assert.ok(existsSync(join(dir, "docs", "extensions", "superpowers.md")));
    assert.ok(existsSync(join(dir, "docs", "extensions", "ecc.md")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local-edit protection, traversal rejection, unknown IDs, and conflict --replace work safely", () => {
  const dir = makeTempDir();
  const fakeSke = makeTempDir("ske-fake-cat-");
  try {
    // Reject traversal and unknown IDs with exit 2
    assert.equal(runSke(["add", "../evil", dir], dir).status, 2);
    assert.equal(runSke(["add", "does-not-exist", dir], dir).status, 2);
    assert.equal(runSke(["remove", "../evil", dir], dir).status, 2);
    assert.equal(runSke(["remove", "unslop", dir], dir).status, 2);

    // Local-edit protection on remove and add
    assert.equal(runSke(["add", "unslop", dir], dir).status, 0);
    const skillPath = join(dir, ".agents", "skills", "unslop", "SKILL.md");
    writeFileSync(skillPath, "# locally edited\n", "utf8");
    assert.notEqual(runSke(["remove", "unslop", dir], dir).status, 0);
    assert.notEqual(runSke(["add", "unslop", dir], dir).status, 0);
    assert.equal(runSke(["remove", "unslop", dir, "--force"], dir).status, 0);
    assert.equal(existsSync(skillPath), false);

    // Fixture conflict test for --replace
    mkdirSync(join(fakeSke, "docs", "registry"), { recursive: true });
    mkdirSync(join(fakeSke, "templates", "skill-packs", "alpha"), { recursive: true });
    mkdirSync(join(fakeSke, "templates", "skill-packs", "beta"), { recursive: true });
    writeFileSync(join(fakeSke, "templates", "skill-packs", "alpha", "SKILL.md"), "# alpha\n", "utf8");
    writeFileSync(join(fakeSke, "templates", "skill-packs", "beta", "SKILL.md"), "# beta\n", "utf8");
    writeFileSync(
      join(fakeSke, SKILL_PACKS_CATALOG_REL),
      JSON.stringify({
        catalogVersion: 1,
        contractVersion: 1,
        packs: [
          {
            id: "alpha", version: "1.0.0", kind: "skill-pack", category: "quality", summary: "a",
            installMode: "local-skill", recommendedProfiles: ["standard"], conflictsWith: ["beta"],
            verificationStatus: "first-party-curated", sourceUrl: null,
            manifestRef: "scripts/adapters/manifests/packs/alpha.json",
            templateRef: "templates/skill-packs/alpha/SKILL.md",
            targetPath: ".agents/skills/alpha/SKILL.md",
          },
          {
            id: "beta", version: "1.0.0", kind: "skill-pack", category: "quality", summary: "b",
            installMode: "local-skill", recommendedProfiles: ["standard"], conflictsWith: ["alpha"],
            verificationStatus: "first-party-curated", sourceUrl: null,
            manifestRef: "scripts/adapters/manifests/packs/beta.json",
            templateRef: "templates/skill-packs/beta/SKILL.md",
            targetPath: ".agents/skills/beta/SKILL.md",
          },
        ],
      }),
      "utf8",
    );

    assert.equal(addSkillPack(dir, "alpha", { skeRoot: fakeSke }).ok, true);
    const conflict = addSkillPack(dir, "beta", { skeRoot: fakeSke });
    assert.equal(conflict.ok, false);
    assert.match(conflict.error, /--replace/);
    const swapped = addSkillPack(dir, "beta", { replace: true, skeRoot: fakeSke });
    assert.equal(swapped.ok, true);
    assert.deepEqual(swapped.replaced, ["alpha"]);
    assert.equal(existsSync(join(dir, ".agents", "skills", "alpha", "SKILL.md")), false);
    assert.equal(existsSync(join(dir, ".agents", "skills", "beta", "SKILL.md")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(fakeSke, { recursive: true, force: true });
  }
});
