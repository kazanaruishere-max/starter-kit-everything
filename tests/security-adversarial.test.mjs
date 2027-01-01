// Wave 5A: Adversarial security tests (Node >=18, ESM, zero runtime deps).
// All tests execute strictly inside isolated temp directories under os.tmpdir().

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { evaluateGuard } from "../scripts/governance.mjs";
import { initProject } from "../scripts/init.mjs";
import { evaluatePreflight } from "../scripts/preflight.mjs";
import { scanFilesForSecrets } from "../scripts/security.mjs";
import { listRepoFiles } from "../scripts/intel/files.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

// Construct synthetic secrets at runtime so this test file itself stays clean.
const SYNTH_AWS = ["AKIA", "0A1B2C3D4E5F6G7H"].join("");
const SYNTH_GHP = ["ghp_", "9z8Y7x6W5v4U3t2S1r0Q9p8O7n6M5l4K3j2I"].join("");
const SYNTH_PASS = ["AdvTest", "SecretPass", "2026!XYZ"].join("");

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempRepo({ branch = "feat/adv" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ske-adv-repo-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Adv Test"]);
  git(root, ["config", "user.email", "ske-adv@example.com"]);
  writeRel(root, "src/app.js", "export const ok = true;\n");
  writeRel(
    root,
    ".handoff/DISCOVERY.md",
    [
      "# Discovery",
      "",
      "| ID | Impact | Question | Default | Status | Decision |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
      "| D-1 | HIGH | Target runtime? | Node 18+ | answered | Node 18+ |",
      "",
    ].join("\n"),
  );
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial commit"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  if (branch && branch !== "main") {
    git(root, ["checkout", "-b", branch]);
  }
  return { root, baseCommit };
}

function makePacket(baseCommit, overrides = {}) {
  return {
    id: "TASK-ADV-001",
    objective: "Adversarial boundary test",
    baseCommit,
    status: "in_progress",
    dependencies: [],
    allowedPaths: ["src/**"],
    forbiddenPaths: [],
    riskTier: "B",
    acceptanceCriteria: ["boundary holds"],
    verificationCommands: ["npm test"],
    ...overrides,
  };
}

function tryCreateSymlink(target, linkPath, type = "file") {
  try {
    symlinkSync(target, linkPath, type);
    return true;
  } catch (err) {
    if (err?.code === "EPERM" || err?.code === "EACCES") {
      return false;
    }
    throw err;
  }
}

test("adversarial: path traversal (../../) is rejected across secret-scan, preflight, init, and intel", () => {
  const outer = mkdtempSync(join(tmpdir(), "ske-adv-outer-"));
  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-adv-pkt-"));
  try {
    const outerSecretPath = join(outer, "outside-secret.js");
    writeFileSync(outerSecretPath, `const api_key = "${SYNTH_PASS}";\n`, "utf8");
    const outerDiscoveryPath = join(outer, "outside-discovery.md");
    writeFileSync(
      outerDiscoveryPath,
      "| ID | Impact | Question | Default | Status | Decision |\n| :--- | :--- | :--- | :--- | :--- | :--- |\n| X-1 | LOW | leak? | no | answered | leaked |\n",
      "utf8",
    );

    // Relative traversal from root -> outer (real existing files outside root)
    const relSecretEscape = relative(root, outerSecretPath).replaceAll("\\", "/");
    const relDiscoveryEscape = relative(root, outerDiscoveryPath).replaceAll("\\", "/");
    assert.ok(relSecretEscape.startsWith(".."), `expected traversal path, got ${relSecretEscape}`);
    assert.ok(relDiscoveryEscape.startsWith(".."), `expected traversal path, got ${relDiscoveryEscape}`);

    // 1. secret-scan must NOT read files outside root
    const secRes = scanFilesForSecrets(root, [relSecretEscape, "src/app.js"]);
    assert.equal(secRes.scannedFiles, 1, "secret-scan must skip traversal path outside root");
    assert.equal(secRes.skippedFiles, 1);
    assert.equal(secRes.findings.length, 0);
    assert.ok(!JSON.stringify(secRes).includes(SYNTH_PASS));

    const secCli = spawnSync(
      process.execPath,
      [SKE_CLI, "secret-scan", root, "--files", relSecretEscape, "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(secCli.status, 0);
    const secParsed = JSON.parse(secCli.stdout);
    assert.equal(secParsed.scannedFiles, 0);
    assert.equal(secParsed.findings.length, 0);
    assert.ok(!secCli.stdout.includes(SYNTH_PASS));

    // 2. preflight must refuse --file pointing outside root
    const pfRes = evaluatePreflight(root, { file: relDiscoveryEscape });
    assert.equal(pfRes.ok, false, "preflight must reject traversal path outside root");
    assert.equal(pfRes.status, "BLOCKED");
    assert.equal(pfRes.exitCode, 1);
    assert.equal(pfRes.items.length, 0);

    const pfCli = spawnSync(
      process.execPath,
      [SKE_CLI, "preflight", root, "--file", relDiscoveryEscape, "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(pfCli.status, 1);
    const pfParsed = JSON.parse(pfCli.stdout);
    assert.equal(pfParsed.ok, false);
    assert.equal(pfParsed.status, "BLOCKED");

    // 3. init refuses filesystem root and SKE package root
    const initPkg = initProject(REPO_ROOT, { dryRun: true });
    assert.equal(initPkg.ok, false);

    // 4. guard blocks traversal patterns outside allowedPaths
    const packetPath = join(packetDir, "task.json");
    writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit, { allowedPaths: ["src/**"] })), "utf8");
    writeRel(root, "outside.txt", "changed\n");
    const guardRes = evaluateGuard(root, { packetPath });
    assert.equal(guardRes.ok, false);
    assert.ok(guardRes.violations.some((v) => v.file === "outside.txt" && v.reason === "outside_allowed_paths"));

    // 5. listRepoFiles only returns paths contained inside root
    const repoFiles = listRepoFiles(root, { isRepo: true });
    for (const f of repoFiles) {
      assert.ok(!f.startsWith(".."), `listRepoFiles returned traversal path: ${f}`);
    }
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
    rmSync(outer, { recursive: true, force: true });
  }
});

test("adversarial: symlink escape is not followed by secret-scan, intel, preflight, or init", () => {
  const outer = mkdtempSync(join(tmpdir(), "ske-adv-sym-out-"));
  const { root } = makeTempRepo();
  const initTarget = mkdtempSync(join(tmpdir(), "ske-adv-sym-init-"));
  try {
    const outerSecret = join(outer, "ext-secret.js");
    const outerOriginal = `export const token = "${SYNTH_GHP}";\n`;
    writeFileSync(outerSecret, outerOriginal, "utf8");
    const outerAgents = join(outer, "AGENTS-EXT.md");
    writeFileSync(outerAgents, "ORIGINAL_OUTER_CONTENT\n", "utf8");

    // Attempt file symlink first; if Windows forbids unprivileged file symlinks, test dir junction.
    const fileSymPath = join(root, "src/link-secret.js");
    const hasFileSym = tryCreateSymlink(outerSecret, fileSymPath, "file");
    const dirSymPath = join(root, "src/ext-dir");
    const hasDirSym = tryCreateSymlink(outer, dirSymPath, process.platform === "win32" ? "junction" : "dir");

    assert.ok(hasFileSym || hasDirSym, "expected at least file symlink or directory junction to succeed");

    if (hasFileSym) {
      // Track symlink inside git to verify git ls-files path as well.
      git(root, ["add", "src/link-secret.js"]);
      const secRes = scanFilesForSecrets(root, ["src/link-secret.js"]);
      assert.equal(secRes.scannedFiles, 0, "secret-scan must not follow file symlink outside root");
      assert.equal(secRes.findings.length, 0);

      const files = listRepoFiles(root, { isRepo: true });
      assert.ok(!files.includes("src/link-secret.js"), "listRepoFiles must not include symlink");

      const pfRes = evaluatePreflight(root, { file: "src/link-secret.js" });
      assert.equal(pfRes.ok, false, "preflight must reject symlink escape");
      assert.equal(pfRes.status, "BLOCKED");
    }

    if (hasDirSym) {
      const secViaDir = scanFilesForSecrets(root, ["src/ext-dir/ext-secret.js"]);
      assert.equal(secViaDir.scannedFiles, 0, "secret-scan must not traverse symlinked dir outside root");
      assert.equal(secViaDir.findings.length, 0);
      assert.ok(!JSON.stringify(secViaDir).includes(SYNTH_GHP));

      const files = listRepoFiles(root, { isRepo: true });
      assert.ok(!files.some((f) => f.startsWith("src/ext-dir/")), "listRepoFiles must not traverse symlinked dir");

      const pfViaDir = evaluatePreflight(root, { file: "src/ext-dir/ext-secret.js" });
      assert.equal(pfViaDir.ok, false, "preflight must reject file under symlinked dir outside root");
      assert.equal(pfViaDir.status, "BLOCKED");
    }

    // Init symlink escape check: refuse writing through a symlink pointing outside targetDir
    const initSymTarget = join(initTarget, "AGENTS.md");
    const hasInitFileSym = tryCreateSymlink(outerAgents, initSymTarget, "file");
    if (hasInitFileSym) {
      const initRes = initProject(initTarget, { preset: "minimal", force: true });
      assert.equal(initRes.ok, false, "initProject must refuse overwriting symlink pointing outside targetDir");
      assert.equal(readFileSync(outerAgents, "utf8"), "ORIGINAL_OUTER_CONTENT\n");
    } else {
      const initDirSym = join(initTarget, ".handoff");
      const hasInitDirSym = tryCreateSymlink(outer, initDirSym, process.platform === "win32" ? "junction" : "dir");
      if (hasInitDirSym) {
        const initRes = initProject(initTarget, { preset: "minimal", force: true });
        assert.equal(initRes.ok, false, "initProject must refuse writing inside symlinked dir pointing outside targetDir");
        assert.equal(existsSync(join(outer, "STATE.md")), false);
      }
    }
  } finally {
    rmSync(initTarget, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
    rmSync(outer, { recursive: true, force: true });
  }
});

test("adversarial: shell metacharacters in file names are never executed by guard, secret-scan, or preflight", () => {
  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-adv-meta-"));
  const markerPath = join(packetDir, "pwned-marker.txt");
  const safeMarker = markerPath.replace(/\\/g, "/");
  try {
    // Names containing spaces, semicolons, &&, $(), and backticks (avoiding characters forbidden on Windows NTFS).
    const weirdNames = [
      "src/file with spaces.js",
      `src/semi;touch ${safeMarker.split("/").at(-1)}.js`,
      "src/amp&&echo pwn.js",
      "src/sub$(echo pwn).js",
      "src/tick`echo pwn`.js",
    ];

    for (const rel of weirdNames) {
      writeRel(root, rel, `export const s = "${SYNTH_AWS}";\n`);
    }

    // 1. secret-scan --json handles metacharacters without executing shell commands
    const secCli = spawnSync(
      process.execPath,
      [SKE_CLI, "secret-scan", root, "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(secCli.status, 1);
    assert.equal(existsSync(markerPath), false);
    assert.ok(!secCli.stdout.includes(SYNTH_AWS), "raw AWS key must not leak in JSON stdout");
    assert.ok(!secCli.stderr.includes(SYNTH_AWS), "raw AWS key must not leak in stderr");
    const secParsed = JSON.parse(secCli.stdout);
    assert.ok(secParsed.findings.length >= weirdNames.length);

    // 2. guard handles metacharacters without executing shell commands
    const packetPath = join(packetDir, "task.json");
    writeFileSync(
      packetPath,
      JSON.stringify(makePacket(baseCommit, { allowedPaths: ["src/**"], riskTier: "B" })),
      "utf8",
    );
    const guardCli = spawnSync(
      process.execPath,
      [SKE_CLI, "guard", "--packet", packetPath, "--json"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(guardCli.status, 1);
    assert.equal(existsSync(markerPath), false);
    assert.ok(!guardCli.stdout.includes(SYNTH_AWS), "raw AWS key must not leak in guard JSON");
    const guardParsed = JSON.parse(guardCli.stdout);
    assert.equal(guardParsed.effectiveRiskTier, "D");

    // 3. preflight handles discovery path with metacharacters without executing shell commands
    const weirdDiscovery = "src/disc $(echo pwn) && `id`.md";
    writeRel(
      root,
      weirdDiscovery,
      "| ID | Impact | Question | Default | Status | Decision |\n| :--- | :--- | :--- | :--- | :--- | :--- |\n| M-1 | HIGH | safe? | yes | answered | yes |\n",
    );
    const pfCli = spawnSync(
      process.execPath,
      [SKE_CLI, "preflight", root, "--file", weirdDiscovery, "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(pfCli.status, 0);
    assert.equal(existsSync(markerPath), false);
    assert.equal(JSON.parse(pfCli.stdout).status, "PASS");
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("adversarial: secret-scan --json redacts synthetic secrets and never leaks raw values", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-adv-redact-"));
  try {
    writeRel(
      root,
      "src/leaks.js",
      [
        `export const aws = "${SYNTH_AWS}";`,
        `export const gh = "${SYNTH_GHP}";`,
        `export const password = "${SYNTH_PASS}";`,
      ].join("\n"),
    );

    const cli = spawnSync(
      process.execPath,
      [SKE_CLI, "secret-scan", root, "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(cli.status, 1);
    for (const secret of [SYNTH_AWS, SYNTH_GHP, SYNTH_PASS]) {
      assert.ok(!cli.stdout.includes(secret), "raw secret leaked in secret-scan --json stdout");
      assert.ok(!cli.stderr.includes(secret), "raw secret leaked in secret-scan --json stderr");
    }
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.findings.length, 3);
    for (const f of parsed.findings) {
      assert.match(f.preview, /^.{0,4}\*\*\*$/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("adversarial: Tier D secret and safety-critical paths cannot be bypassed by --approve-tier-c", () => {
  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-adv-tierd-"));
  try {
    const packetPath = join(packetDir, "task.json");
    writeFileSync(
      packetPath,
      JSON.stringify(makePacket(baseCommit, { allowedPaths: ["**"], forbiddenPaths: [], riskTier: "C" })),
      "utf8",
    );

    // 1. Secret file (.env.production) + --approve-tier-c -> still BLOCKED (Tier D)
    writeRel(root, ".env.production", `API_KEY=${SYNTH_PASS}\n`);
    const envRes = spawnSync(
      process.execPath,
      [SKE_CLI, "guard", "--packet", packetPath, "--approve-tier-c", "--json"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(envRes.status, 1);
    const envParsed = JSON.parse(envRes.stdout);
    assert.equal(envParsed.status, "BLOCKED");
    assert.equal(envParsed.effectiveRiskTier, "D");
    assert.equal(envParsed.tierCApproved, true);
    assert.ok(!envRes.stdout.includes(SYNTH_PASS));

    rmSync(join(root, ".env.production"));

    // 2. Custom Tier D path via ske.config.json customRiskPaths + --approve-tier-c -> still BLOCKED (Tier D)
    writeRel(root, "ske.config.json", JSON.stringify({
      version: 1,
      tier: "standard",
      mode: "local",
      steered: true,
      customRiskPaths: { tierD: ["config/safety_limits.yaml"] },
    }, null, 2));
    writeRel(root, "config/safety_limits.yaml", "max_torque_nm: 50\n");
    const roboRes = spawnSync(
      process.execPath,
      [SKE_CLI, "guard", "--packet", packetPath, "--approve-tier-c", "--json"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(roboRes.status, 1);
    const roboParsed = JSON.parse(roboRes.stdout);
    assert.equal(roboParsed.status, "BLOCKED");
    assert.equal(roboParsed.effectiveRiskTier, "D");
    assert.equal(roboParsed.tierCApproved, true);
    assert.ok(roboParsed.violations.some((v) => v.reason === "custom_tier_d_path"));
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
