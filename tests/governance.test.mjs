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

function makeTempRepo() {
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

test("riskTier escalates to C for package.json and CI workflow changes", () => {
  assert.equal(classifyRiskTier([]), "A");
  assert.equal(classifyRiskTier(["src/app.js"]), "B");
  assert.equal(classifyRiskTier(["package.json"]), "C");
  assert.equal(classifyRiskTier([".github/workflows/ci.yml"]), "C");
  assert.equal(classifyRiskTier(["docs/schemas/foo.schema.json"]), "C");
  assert.equal(classifyRiskTier([".env.local"]), "D");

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

    const cliRes = spawnSync(process.execPath, [SKE_CLI, "guard", "--packet", packetPath, "--json"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(cliRes.status, 0, cliRes.stderr);
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.status, "PASS");
    assert.equal(parsed.declaredRiskTier, "B");
    assert.equal(parsed.effectiveRiskTier, "C");
    assert.equal(parsed.tierEscalated, true);
    assert.equal(parsed.approvalRequired, true);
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
