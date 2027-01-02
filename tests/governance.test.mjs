import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import {
  classifyRiskTier,
  evaluateGuard,
  formatGuardReport,
  TASK_PACKET_SCHEMA_PATH,
  validateTaskPacket,
} from "../scripts/governance.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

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

function makePacket(baseCommit, overrides = {}) {
  return {
    id: "TASK-101",
    objective: "Update module inside allowed scope",
    baseCommit,
    status: "in_progress",
    dependencies: [],
    allowedPaths: ["src/**"],
    forbiddenPaths: ["secrets/**"],
    riskTier: "B",
    acceptanceCriteria: ["unit tests pass"],
    verificationCommands: ["npm test"],
    ...overrides,
  };
}

function makeTempRepo({ branch = "feat/test" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ske-gov-test-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
  writeRel(root, "src/index.js", "export const v = 1;\n");
  writeRel(root, "package.json", JSON.stringify({ name: "tmp-app", version: "1.0.0" }, null, 2));
  writeRel(root, ".github/workflows/ci.yml", "name: ci\non: [push]\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial commit"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  if (branch && branch !== "main") {
    git(root, ["checkout", "-b", branch]);
  }
  return { root, baseCommit };
}

test("task-packet.schema.json is Draft 2020-12 and validateTaskPacket fails fast", () => {
  const schema = JSON.parse(readFileSync(join(REPO_ROOT, TASK_PACKET_SCHEMA_PATH), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.additionalProperties, false);
  for (const field of [
    "id",
    "objective",
    "baseCommit",
    "status",
    "dependencies",
    "allowedPaths",
    "forbiddenPaths",
    "riskTier",
    "acceptanceCriteria",
    "verificationCommands",
  ]) {
    assert.ok(schema.required.includes(field), `missing required field '${field}' in schema`);
  }

  const valid = makePacket("abc1234");
  assert.equal(validateTaskPacket(valid).ok, true);

  const missingObj = { ...valid };
  delete missingObj.objective;
  const r1 = validateTaskPacket(missingObj);
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes("objective")));

  const badTier = makePacket("abc1234", { riskTier: "Z" });
  const r2 = validateTaskPacket(badTier);
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes("riskTier")));

  const badStatus = makePacket("abc1234", { status: "shipped" });
  const r3 = validateTaskPacket(badStatus);
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes("status")));

  const extra = makePacket("abc1234", { extraField: true });
  const r4 = validateTaskPacket(extra);
  assert.equal(r4.ok, false);
  assert.ok(r4.errors.some((e) => e.includes("unexpected")));
});

test("guard passes changes inside allowedPaths and blocks out-of-scope or .env writes", () => {
  const { root, baseCommit } = makeTempRepo();
  try {
    // 1. Inside allowedPaths -> PASS
    writeRel(root, "src/index.js", "export const v = 2;\n");
    // Put packet outside repo so untracked packet file doesn't count as a diff violation.
    const packetDir = mkdtempSync(join(tmpdir(), "ske-packet-"));
    try {
      const packetPath = join(packetDir, "task.json");
      writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit), null, 2));

      const passRes = evaluateGuard(root, { packetPath });
      assert.equal(passRes.ok, true);
      assert.equal(passRes.status, "PASS");
      assert.deepEqual(passRes.changedFiles, ["src/index.js"]);
      assert.equal(passRes.effectiveRiskTier, "B");
      assert.equal(passRes.approvalRequired, false);

      // 2. Outside allowedPaths -> BLOCKED
      writeRel(root, "README.md", "# unapproved\n");
      const outRes = evaluateGuard(root, { packetPath });
      assert.equal(outRes.ok, false);
      assert.equal(outRes.status, "BLOCKED");
      assert.ok(outRes.violations.some((v) => v.file === "README.md" && v.reason === "outside_allowed_paths"));

      // 3. Touching .env (even when allowedPaths includes everything) -> BLOCKED
      rmSync(join(root, "README.md"));
      writeRel(root, ".env", "API_KEY=dummy\n");
      const permissivePacket = join(packetDir, "permissive.json");
      writeFileSync(permissivePacket, JSON.stringify(makePacket(baseCommit, { allowedPaths: ["**"] }), null, 2));

      const envRes = evaluateGuard(root, { packetPath: permissivePacket });
      assert.equal(envRes.ok, false);
      assert.equal(envRes.status, "BLOCKED");
      assert.ok(envRes.violations.some((v) => v.file === ".env" && v.reason === "default_sensitive_path"));

      // CLI returns exit 1 on BLOCKED and JSON output
      const cliBlocked = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", permissivePacket, "--json"], {
        cwd: root,
        encoding: "utf8",
      });
      assert.equal(cliBlocked.status, 1);
      const parsedBlocked = JSON.parse(cliBlocked.stdout);
      assert.equal(parsedBlocked.status, "BLOCKED");
    } finally {
      rmSync(packetDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("riskTier escalates to C and hard-gates without --approve-tier-c", () => {
  assert.equal(classifyRiskTier([]), "A");
  assert.equal(classifyRiskTier(["src/app.js"]), "B");
  assert.equal(classifyRiskTier(["package.json"]), "C");
  assert.equal(classifyRiskTier([".github/workflows/ci.yml"]), "C");
  assert.equal(classifyRiskTier(["docs/schemas/foo.schema.json"]), "C");
  assert.equal(classifyRiskTier([".env.local"]), "D");
  assert.equal(classifyRiskTier(["certs/server.pem"]), "D");
  assert.equal(classifyRiskTier(["keys/private.key"]), "D");

  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-tier-"));
  try {
    writeRel(root, "package.json", JSON.stringify({ name: "tmp-app", version: "1.0.1" }, null, 2));
    writeRel(root, ".github/workflows/ci.yml", "name: ci\non: [push, pull_request]\n");
    const packetPath = join(packetDir, "task-tier.json");
    writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit, {
      allowedPaths: ["package.json", ".github/workflows/**"],
      riskTier: "B",
    }), null, 2));

    // Without --approve-tier-c -> BLOCKED (exit 1)
    const blockedRes = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(blockedRes.status, 1, blockedRes.stderr || blockedRes.stdout);
    const parsedBlocked = JSON.parse(blockedRes.stdout);
    assert.equal(parsedBlocked.status, "BLOCKED");
    assert.equal(parsedBlocked.declaredRiskTier, "B");
    assert.equal(parsedBlocked.effectiveRiskTier, "C");
    assert.equal(parsedBlocked.tierEscalated, true);
    assert.equal(parsedBlocked.approvalRequired, true);
    assert.equal(parsedBlocked.tierCApproved, false);
    assert.ok(parsedBlocked.errors.some((e) => e.includes("--approve-tier-c")));

    // With --approve-tier-c -> PASS (exit 0)
    const approvedRes = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--approve-tier-c", "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(approvedRes.status, 0, approvedRes.stderr || approvedRes.stdout);
    const parsedApproved = JSON.parse(approvedRes.stdout);
    assert.equal(parsedApproved.status, "PASS");
    assert.equal(parsedApproved.effectiveRiskTier, "C");
    assert.equal(parsedApproved.tierEscalated, true);
    assert.equal(parsedApproved.approvalRequired, true);
    assert.equal(parsedApproved.tierCApproved, true);
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("Tier D (.env*, .pem, .key) stays BLOCKED even with --approve-tier-c", () => {
  const cases = [
    [".env.local", "SECRET=dummy\n"],
    ["certs/server.pem", "-----BEGIN CERTIFICATE-----\nDUMMY\n-----END CERTIFICATE-----\n"],
    ["keys/app.key", "dummy-key-content\n"],
  ];

  for (const [relFile, content] of cases) {
    const { root, baseCommit } = makeTempRepo();
    const packetDir = mkdtempSync(join(tmpdir(), "ske-tierd-"));
    try {
      writeRel(root, relFile, content);
      const packetPath = join(packetDir, "tier-d.json");
      writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit, {
        allowedPaths: ["**"],
        forbiddenPaths: [],
        riskTier: "C",
      }), null, 2));

      const res = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--approve-tier-c", "--json"], {
        cwd: root,
        encoding: "utf8",
      });
      assert.equal(res.status, 1, `expected BLOCKED for ${relFile}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.status, "BLOCKED");
      assert.equal(parsed.effectiveRiskTier, "D");
      assert.ok(parsed.errors.some((e) => e.includes("Tier D")));
    } finally {
      rmSync(packetDir, { recursive: true, force: true });
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("gitignored unstaged Tier D files are allowed while staged (git add -f) and untracked non-ignored Tier D files stay BLOCKED", () => {
  const { root, baseCommit } = makeTempRepo();
  const packetDir = mkdtempSync(join(tmpdir(), "ske-tierd-ignored-"));
  try {
    writeRel(root, ".gitignore", ".env.*\n!.env.example\nnode_modules/\ndist/\n.ske/\n");
    git(root, ["add", ".gitignore"]);
    git(root, ["commit", "-m", "add gitignore"]);
    const base = git(root, ["rev-parse", "HEAD"]);

    const packetPath = join(packetDir, "task.json");
    writeFileSync(
      packetPath,
      JSON.stringify(makePacket(base, { allowedPaths: ["src/**", ".env.example", ".env.sample", ".env.template"] }), null, 2),
    );

    // 1. Ordinary ignored build/dep files + .env templates + gitignored unstaged .env.local do NOT trigger block
    writeRel(root, "dist/app.js", "console.log('built');\n");
    writeRel(root, "node_modules/x.js", "module.exports = {};\n");
    writeRel(root, ".ske/cache.json", "{}\n");
    writeRel(root, ".env.example", "API_KEY=\n");
    writeRel(root, ".env.sample", "API_KEY=\n");
    writeRel(root, ".env.template", "API_KEY=\n");
    writeRel(root, ".env.local", "LOCAL_QA_MODE=1\n");

    const cleanRes = evaluateGuard(root, { packetPath });
    assert.equal(cleanRes.ok, true, JSON.stringify(cleanRes));
    assert.equal(cleanRes.status, "PASS");
    assert.ok(!cleanRes.changedFiles.includes("dist/app.js"));
    assert.ok(!cleanRes.changedFiles.includes("node_modules/x.js"));
    assert.ok(!cleanRes.changedFiles.includes(".ske/cache.json"));
    assert.ok(!cleanRes.changedFiles.includes(".env.local"));

    // 2. Force-staged gitignored .env.local and untracked non-ignored server.key -> BLOCKED (without and with --approve-tier-c)
    git(root, ["add", "-f", ".env.local"]);
    writeRel(root, "server.key", "dummy-key\n");

    const blockedNoApprove = evaluateGuard(root, { packetPath, approveTierC: false });
    assert.equal(blockedNoApprove.ok, false);
    assert.equal(blockedNoApprove.status, "BLOCKED");
    assert.equal(blockedNoApprove.effectiveRiskTier, "D");
    assert.ok(blockedNoApprove.violations.some((v) => v.file === ".env.local" && v.reason === "default_sensitive_path"));
    assert.ok(blockedNoApprove.violations.some((v) => v.file === "server.key" && v.reason === "default_sensitive_path"));

    const blockedWithApprove = evaluateGuard(root, { packetPath, approveTierC: true });
    assert.equal(blockedWithApprove.ok, false);
    assert.equal(blockedWithApprove.status, "BLOCKED");
    assert.equal(blockedWithApprove.effectiveRiskTier, "D");
    assert.ok(blockedWithApprove.errors.some((e) => e.includes("Tier D")));
    assert.ok(baseCommit.length >= 7);
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("ske check integrates capability registry validation gate", () => {
  const res = spawnSync(process.execPath, [SKE_CLI, "check"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /registry: 8 capability\(ies\) valid/);
});

test("protected branch guard blocks edits on main, passes on feat/test, and allows detached HEAD", () => {
  const { root, baseCommit } = makeTempRepo({ branch: "main" });
  const packetDir = mkdtempSync(join(tmpdir(), "ske-branch-"));
  try {
    const packetPath = join(packetDir, "task.json");
    writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit), null, 2));

    // 1. Edit file on main -> BLOCKED (protected_branch_mutation, exit 1) with remediation
    writeRel(root, "src/index.js", "export const v = 2;\n");
    const cliMain = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(cliMain.status, 1, cliMain.stderr || cliMain.stdout);
    const parsedMain = JSON.parse(cliMain.stdout);
    assert.equal(parsedMain.status, "BLOCKED");
    assert.equal(parsedMain.currentBranch, "main");
    assert.ok(parsedMain.violations.some((v) => v.reason === "protected_branch_mutation"));
    assert.match(parsedMain.remediation, /git checkout -b/);
    assert.match(parsedMain.remediation, /pull request/i);

    const textMain = formatGuardReport(parsedMain);
    assert.match(textMain, /REMEDIATION:/);

    // 2. Edit the same file on feat/test -> PASS
    git(root, ["checkout", "-b", "feat/test"]);
    const featRes = evaluateGuard(root, { packetPath });
    assert.equal(featRes.ok, true, JSON.stringify(featRes));
    assert.equal(featRes.status, "PASS");
    assert.equal(featRes.currentBranch, "feat/test");
    assert.equal(featRes.remediation, null);

    // 3. Detached HEAD -> no false-positive protected_branch_mutation
    git(root, ["checkout", "--detach", baseCommit]);
    const detachedRes = evaluateGuard(root, { packetPath });
    assert.equal(detachedRes.ok, true, JSON.stringify(detachedRes));
    assert.equal(detachedRes.status, "PASS");
    assert.equal(detachedRes.currentBranch, "HEAD");
    assert.ok(!detachedRes.violations.some((v) => v.reason === "protected_branch_mutation"));
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("hardcoded secret in changed file escalates to Tier D BLOCKED even with --approve-tier-c and stays masked", () => {
  const { root, baseCommit } = makeTempRepo({ branch: "feat/secret-test" });
  const packetDir = mkdtempSync(join(tmpdir(), "ske-secret-gov-"));
  const fakeSecret = ["Super", "Secret", "ProdPass", "12345!"].join("");
  try {
    writeRel(root, "src/index.js", `export const password = "${fakeSecret}";\n`);
    const packetPath = join(packetDir, "task.json");
    writeFileSync(packetPath, JSON.stringify(makePacket(baseCommit, { allowedPaths: ["src/**"], riskTier: "B" }), null, 2));

    const cli = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--approve-tier-c", "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(cli.status, 1, cli.stderr || cli.stdout);
    assert.ok(!cli.stdout.includes(fakeSecret), "raw secret leaked in JSON guard output");
    assert.ok(!cli.stderr.includes(fakeSecret), "raw secret leaked in stderr");

    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.status, "BLOCKED");
    assert.equal(parsed.effectiveRiskTier, "D");
    assert.equal(parsed.tierEscalated, true);
    assert.ok(parsed.violations.some((v) => v.file === "src/index.js" && v.reason === "secret_detected"));
    assert.ok(parsed.secretFindings.length === 1);
    assert.equal(parsed.secretFindings[0].preview, "Supe***");

    const reportText = formatGuardReport(parsed);
    assert.ok(!reportText.includes(fakeSecret), "raw secret leaked in text guard report");
    assert.match(reportText, /Supe\*\*\*/);
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("docs/project/task-packet.example.json is valid against task-packet.schema.json", () => {
  const examplePath = join(REPO_ROOT, "docs/project/task-packet.example.json");
  const example = JSON.parse(readFileSync(examplePath, "utf8"));
  const res = validateTaskPacket(example);
  assert.equal(res.ok, true, `task-packet.example.json invalid: ${res.errors.join("; ")}`);
});

test("protectedBranchPolicy=warn allows main edit with warning ONLY for hackathon+local; Tier D, allowedPaths, and team mode stay BLOCKED", () => {
  const packetDir = mkdtempSync(join(tmpdir(), "ske-policy-"));
  const { root: localRoot, baseCommit: localBase } = makeTempRepo({ branch: "main" });
  const { root: teamRoot, baseCommit: teamBase } = makeTempRepo({ branch: "main" });
  try {
    // 1. hackathon + local + protectedBranchPolicy=warn
    writeRel(localRoot, "ske.config.json", JSON.stringify({
      version: 1,
      mode: "local",
      profile: "hackathon",
      preset: "minimal",
      gates: { protectedBranchPolicy: "warn" },
    }, null, 2));
    git(localRoot, ["add", "ske.config.json"]);
    git(localRoot, ["commit", "-m", "chore: add hackathon local config"]);
    const hackLocalBase = git(localRoot, ["rev-parse", "HEAD"]);

    const localPacket = join(packetDir, "local.json");
    writeFileSync(localPacket, JSON.stringify(makePacket(hackLocalBase, { allowedPaths: ["src/**"], riskTier: "B" }), null, 2));

    // 1a. Allowed edit on main -> PASS with warning
    writeRel(localRoot, "src/index.js", "export const v = 2;\n");
    const warnPass = evaluateGuard(localRoot, { packetPath: localPacket });
    assert.equal(warnPass.ok, true, JSON.stringify(warnPass));
    assert.equal(warnPass.status, "PASS");
    assert.equal(warnPass.protectedBranchPolicy, "warn");
    assert.ok(warnPass.warnings.length >= 1);
    assert.match(formatGuardReport(warnPass), /WARNING:/);

    // 1b. Out-of-scope edit on main -> still BLOCKED
    writeRel(localRoot, "README.md", "# outside scope\n");
    const outScope = evaluateGuard(localRoot, { packetPath: localPacket });
    assert.equal(outScope.ok, false);
    assert.equal(outScope.status, "BLOCKED");
    assert.ok(outScope.violations.some((v) => v.file === "README.md" && v.reason === "outside_allowed_paths"));
    rmSync(join(localRoot, "README.md"));

    // 1c. Tier D (.env, .key, secret) on main -> ALWAYS hard-blocked
    const permissiveLocalPacket = join(packetDir, "local-perm.json");
    writeFileSync(permissiveLocalPacket, JSON.stringify(makePacket(hackLocalBase, { allowedPaths: ["**"], forbiddenPaths: [], riskTier: "C" }), null, 2));
    writeRel(localRoot, ".env", "API_KEY=dummy\n");
    const envBlocked = evaluateGuard(localRoot, { packetPath: permissiveLocalPacket, approveTierC: true });
    assert.equal(envBlocked.ok, false);
    assert.equal(envBlocked.effectiveRiskTier, "D");
    assert.ok(envBlocked.violations.some((v) => v.file === ".env" && v.reason === "default_sensitive_path"));
    rmSync(join(localRoot, ".env"));

    writeRel(localRoot, "private.key", "dummy-key\n");
    const keyBlocked = evaluateGuard(localRoot, { packetPath: permissiveLocalPacket, approveTierC: true });
    assert.equal(keyBlocked.ok, false);
    assert.equal(keyBlocked.effectiveRiskTier, "D");
    rmSync(join(localRoot, "private.key"));

    const fakeSecret = ["Super", "Secret", "HackToken", "98765!"].join("");
    writeRel(localRoot, "src/index.js", `export const token = "${fakeSecret}";\n`);
    const secretBlocked = evaluateGuard(localRoot, { packetPath: permissiveLocalPacket, approveTierC: true });
    assert.equal(secretBlocked.ok, false);
    assert.equal(secretBlocked.effectiveRiskTier, "D");
    assert.ok(secretBlocked.violations.some((v) => v.reason === "secret_detected"));

    // 2. hackathon + team + protectedBranchPolicy=warn -> MUST STILL BLOCK on main
    writeRel(teamRoot, "ske.config.json", JSON.stringify({
      version: 1,
      mode: "team",
      profile: "hackathon",
      preset: "minimal",
      gates: { protectedBranchPolicy: "warn" },
    }, null, 2));
    git(teamRoot, ["add", "ske.config.json"]);
    git(teamRoot, ["commit", "-m", "chore: add hackathon team config"]);
    const hackTeamBase = git(teamRoot, ["rev-parse", "HEAD"]);

    const teamPacket = join(packetDir, "team.json");
    writeFileSync(teamPacket, JSON.stringify(makePacket(hackTeamBase, { allowedPaths: ["src/**"], riskTier: "B" }), null, 2));
    writeRel(teamRoot, "src/index.js", "export const v = 2;\n");

    const teamBlocked = evaluateGuard(teamRoot, { packetPath: teamPacket });
    assert.equal(teamBlocked.ok, false);
    assert.equal(teamBlocked.status, "BLOCKED");
    assert.equal(teamBlocked.protectedBranchPolicy, "block");
    assert.ok(teamBlocked.violations.some((v) => v.reason === "protected_branch_mutation"));
    assert.ok(localBase.length >= 7 && teamBase.length >= 7);
  } finally {
    rmSync(packetDir, { recursive: true, force: true });
    rmSync(localRoot, { recursive: true, force: true });
    rmSync(teamRoot, { recursive: true, force: true });
  }
});
