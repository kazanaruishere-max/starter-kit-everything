// v0.5.0 Phase 2 regression tests:
// 1. Zero production references to robotics.mjs, project-profiles, docs/presets, and 8 i18n stubs.
// 2. `ske init --tier standard --mode local` emits clean canonical ske.config.json (no legacy fields).
// 3. `customRiskPaths` blocks custom Tier C/D paths; core Tier D (.env, .pem) remains fail-closed.
// 4. Operator-owned `AGENTS.local.md` is never overwritten or marked CONFLICT by `ske sync`.
// 5. `ske check` always-loaded token budget <= 850 / 2000, GEMINI.md and CLAUDE.md each < 75 tokens.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateGuard } from "../scripts/governance.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function runGit(args, cwd) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

test("Phase 2.1: zero production references to removed presets, robotics, benchmarks, and 8 i18n stubs", () => {
  const forbiddenPaths = [
    "scripts/intel/robotics.mjs",
    "docs/registry/project-profiles.json",
    "templates/project-profiles",
    "scripts/adapters/manifests/profiles",
    "docs/presets",
    "benchmarks",
    "scripts/benchmark-runner.mjs",
    "scripts/benchmark-report.mjs",
    ...["ar", "es", "fr", "hi", "ja", "pt", "ru", "zh-CN"].map((lang) => `docs/i18n/${lang}/README.md`),
  ];
  for (const rel of forbiddenPaths) {
    assert.equal(existsSync(join(REPO_ROOT, rel)), false, `Expected removed path not to exist: ${rel}`);
  }

  const forbiddenRefs = [
    "robotics.mjs",
    "project-profiles.json",
    "templates/project-profiles",
    "docs/presets",
    "benchmark-runner.mjs",
    "benchmark-report.mjs",
    "docs/i18n/zh-CN/README.md",
    "docs/i18n/ar/README.md",
  ];
  const scriptFiles = walkFiles(join(REPO_ROOT, "scripts")).filter((f) => /\.(mjs|json)$/.test(f));
  for (const file of scriptFiles) {
    const text = readFileSync(file, "utf8");
    for (const needle of forbiddenRefs) {
      assert.equal(text.includes(needle), false, `Unexpected reference '${needle}' in ${file}`);
    }
  }
});

test("Phase 2.2: ske init --tier standard --mode local writes clean canonical ske.config.json", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-p2-init-"));
  try {
    const res = runSke(["init", dir, "--tier", "standard", "--mode", "local", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const cfg = JSON.parse(readFileSync(join(dir, "ske.config.json"), "utf8"));
    assert.equal(cfg.version, 1);
    assert.equal(cfg.tier, "standard");
    assert.equal(cfg.mode, "local");
    for (const legacy of ["profile", "profiles", "preset", "stackPreset", "domainProfile"]) {
      assert.equal(legacy in cfg, false, `Legacy field '${legacy}' must not be emitted`);
    }
    assert.ok(cfg.commands && typeof cfg.commands === "object");
    assert.ok(cfg.customRiskPaths && Array.isArray(cfg.customRiskPaths.tierC) && Array.isArray(cfg.customRiskPaths.tierD));
    assert.ok(Array.isArray(cfg.customGates));
    assert.ok(cfg.upgrade.operatorOwned.includes("AGENTS.local.md"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 2.3: customRiskPaths blocks custom Tier C/D and core Tier D stays fail-closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-p2-guard-"));
  try {
    runGit(["init", "-b", "main"], dir);
    runGit(["config", "user.email", "test@example.com"], dir);
    runGit(["config", "user.name", "Test User"], dir);

    writeFileSync(
      join(dir, "ske.config.json"),
      JSON.stringify({
        version: 1,
        tier: "standard",
        mode: "local",
        steered: true,
        customRiskPaths: {
          tierC: ["firmware/**"],
          tierD: ["safety_limits.yaml"],
        },
      }, null, 2),
      "utf8",
    );
    mkdirSync(join(dir, "firmware"), { recursive: true });
    writeFileSync(join(dir, "firmware", "motor.c"), "// init\n", "utf8");
    writeFileSync(join(dir, "safety_limits.yaml"), "max_speed: 1\n", "utf8");
    runGit(["add", "."], dir);
    runGit(["commit", "-m", "chore: base"], dir);
    const baseCommit = runGit(["rev-parse", "HEAD"], dir);
    runGit(["checkout", "-b", "feat/test-custom-risk"], dir);

    const packet = {
      id: "TASK-001",
      objective: "Verify custom risk paths and core Tier D fail-closed",
      baseCommit,
      status: "in_progress",
      dependencies: [],
      allowedPaths: ["task-packet.json", "firmware/**", "safety_limits.yaml", ".env", "server.pem"],
      forbiddenPaths: [],
      riskTier: "B",
      acceptanceCriteria: ["Custom paths enforced"],
      verificationCommands: ["echo ok"],
    };
    const packetPath = join(dir, "task-packet.json");
    writeFileSync(packetPath, JSON.stringify(packet, null, 2), "utf8");

    // Custom Tier C blocks without --approve-tier-c, passes with it.
    writeFileSync(join(dir, "firmware", "motor.c"), "// updated\n", "utf8");
    const cBlocked = evaluateGuard(dir, { packetPath: "task-packet.json", baseCommit, approveTierC: false });
    assert.equal(cBlocked.ok, false);
    assert.equal(cBlocked.effectiveRiskTier, "C");
    const cApproved = evaluateGuard(dir, { packetPath: "task-packet.json", baseCommit, approveTierC: true });
    assert.equal(cApproved.ok, true);

    // Custom Tier D blocks even with --approve-tier-c.
    writeFileSync(join(dir, "safety_limits.yaml"), "max_speed: 99\n", "utf8");
    const dBlocked = evaluateGuard(dir, { packetPath: "task-packet.json", baseCommit, approveTierC: true });
    assert.equal(dBlocked.ok, false);
    assert.equal(dBlocked.effectiveRiskTier, "D");
    assert.ok(dBlocked.violations.some((v) => v.reason === "custom_tier_d_path"));

    // Core Tier D (.env, .pem) stays fail-closed even when customRiskPaths is empty.
    writeFileSync(join(dir, "safety_limits.yaml"), "max_speed: 1\n", "utf8");
    writeFileSync(
      join(dir, "ske.config.json"),
      JSON.stringify({
        version: 1,
        tier: "standard",
        mode: "local",
        steered: true,
        customRiskPaths: { tierC: [], tierD: [] },
      }, null, 2),
      "utf8",
    );
    writeFileSync(join(dir, ".env"), "APP_MODE=test\n", "utf8");
    writeFileSync(join(dir, "server.pem"), "not-a-real-cert\n", "utf8");
    const coreBlocked = evaluateGuard(dir, { packetPath: "task-packet.json", baseCommit, approveTierC: true });
    assert.equal(coreBlocked.ok, false);
    assert.equal(coreBlocked.effectiveRiskTier, "D");
    assert.ok(coreBlocked.violations.some((v) => v.file === ".env" && v.reason === "default_sensitive_path"));
    assert.ok(coreBlocked.violations.some((v) => v.file === "server.pem" && v.reason === "default_sensitive_path"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 2.4: AGENTS.local.md overlay is never overwritten or flagged CONFLICT by ske sync", () => {
  const dir = mkdtempSync(join(tmpdir(), "ske-p2-overlay-"));
  try {
    const initRes = runSke(["init", dir, "--tier", "standard", "--mode", "local"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    const localContent = "# Local Project Rules\nKeep this file operator-owned.\n";
    writeFileSync(join(dir, "AGENTS.local.md"), localContent, "utf8");

    const syncRes = runSke(["sync", dir, "--json"]);
    assert.equal(syncRes.status, 0, syncRes.stderr || syncRes.stdout);
    const parsed = JSON.parse(syncRes.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.conflicts, 0);
    assert.equal(readFileSync(join(dir, "AGENTS.local.md"), "utf8"), localContent);
    assert.ok(readFileSync(join(dir, "AGENTS.md"), "utf8").includes("AGENTS.local.md"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 2.5: ske check always-loaded token budget <= 850 / 2000 and thin pointers < 75 tokens", () => {
  const res = runSke(["check"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);

  const totalMatch = res.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(totalMatch, `Expected total token budget line in:\n${res.stdout}`);
  const totalTokens = Number(totalMatch[1]);
  assert.ok(totalTokens <= 850, `Expected total always-loaded tokens <= 850, got ${totalTokens}`);

  for (const pointer of ["GEMINI.md", "CLAUDE.md"]) {
    const m = res.stdout.match(new RegExp(`budget:\\s*${pointer.replace(".", "\\.")}\\s+\\d+\\s+lines,\\s*~(\\d+)\\s+tokens`));
    assert.ok(m, `Expected budget line for ${pointer}`);
    const tokens = Number(m[1]);
    assert.ok(tokens < 75, `Expected ${pointer} tokens < 75, got ${tokens}`);
  }
});
