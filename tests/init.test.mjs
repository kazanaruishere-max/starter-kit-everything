import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function makeTempDir(prefix = "ske-init-test-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runCli(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("package.json exposes bin.ske pointing to ./scripts/ske.mjs with node shebang", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.bin?.ske, "./scripts/ske.mjs");

  const cliSource = readFileSync(SKE_CLI, "utf8");
  const firstLine = cliSource.split(/\r?\n/, 1)[0];
  assert.equal(firstLine, "#!/usr/bin/env node");
});

test("init tier=lite creates only minimal files without internal dirs or legacy fields", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--tier", "lite", "--json"], tmpdir());
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.tier, "lite");
    assert.equal(json.dryRun, false);
    assert.deepEqual(
      json.created.sort(),
      [
        ".handoff/LOG.md",
        ".handoff/PLAN.md",
        ".handoff/STATE.md",
        "AGENTS.md",
        "CLAUDE.md",
        "GEMINI.md",
        "VERIFY.md",
        "ske.config.json",
      ],
    );
    assert.deepEqual(json.skipped, []);
    assert.deepEqual(json.overwritten, []);

    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), false);
    assert.equal(existsSync(join(target, "tests")), false);
    assert.equal(existsSync(join(target, "docs/benchmarks")), false);
    assert.equal(existsSync(join(target, ".agents")), false);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.equal("domainProfile" in cfg, false);
    assert.equal("profile" in cfg, false);
    assert.equal("preset" in cfg, false);
    assert.equal(cfg.features.guard, true);
    assert.equal(cfg.features.secretScan, true);
    assert.equal(cfg.features.preflight, true);
    assert.equal(cfg.features.audit, false);
    assert.equal(cfg.features.e2e, false);

    const state = readFileSync(join(target, ".handoff/STATE.md"), "utf8");
    assert.doesNotMatch(state, /feat\/readme-i18n-mcp/);
    assert.match(state, /Tier:\s*`?lite`?/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init tier=standard is lean (no docs/project templates) with audit and e2e enabled", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--tier", "standard", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.tier, "standard");
    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), false);
    assert.equal(existsSync(join(target, ".handoff/DISCOVERY.md")), false);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.equal("domainProfile" in cfg, false);
    assert.equal(cfg.features.audit, true);
    assert.equal(cfg.features.e2e, true);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init tier=strict includes task-packet-template and blocks protected branches", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--tier", "strict", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.tier, "strict");
    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), true);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.equal("domainProfile" in cfg, false);
    assert.equal(cfg.gates.protectedBranchPolicy, "block");
    assert.equal(cfg.features.audit, true);
    assert.equal(cfg.features.e2e, true);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init is non-destructive by default and skips existing files on second run", () => {
  const target = makeTempDir();
  try {
    const first = runCli(["init", target, "--preset", "minimal", "--json"]);
    assert.equal(first.status, 0, first.stderr || first.stdout);

    const marker = "# custom agents\n";
    writeFileSync(join(target, "AGENTS.md"), marker, "utf8");

    const second = runCli(["init", target, "--preset", "minimal", "--json"]);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const json = JSON.parse(second.stdout);

    assert.equal(json.ok, true);
    assert.deepEqual(json.created, []);
    assert.ok(json.skipped.length > 0);
    assert.deepEqual(json.overwritten, []);
    assert.equal(readFileSync(join(target, "AGENTS.md"), "utf8"), marker);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init --force overwrites existing files and records them in overwritten", () => {
  const target = makeTempDir();
  try {
    const first = runCli(["init", target, "--preset", "minimal", "--json"]);
    assert.equal(first.status, 0, first.stderr || first.stdout);

    writeFileSync(join(target, "AGENTS.md"), "# stale\n", "utf8");

    const second = runCli(["init", target, "--preset", "minimal", "--force", "--json"]);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const json = JSON.parse(second.stdout);

    assert.equal(json.ok, true);
    assert.deepEqual(json.created, []);
    assert.deepEqual(json.skipped, []);
    assert.ok(json.overwritten.length > 0);
    assert.notEqual(readFileSync(join(target, "AGENTS.md"), "utf8"), "# stale\n");
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init --dry-run reports plan without writing files to disk", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--preset", "standard", "--dry-run", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.dryRun, true);
    assert.ok(json.created.length > 0);
    assert.deepEqual(readdirSync(target), []);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init rejects invalid tier with exit code 1", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--tier", "invalid-tier"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /Invalid tier/i);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init --tier lite/standard/strict sets tier, files, and protectedBranchPolicy", () => {
  const liteLocal = makeTempDir();
  const liteTeam = makeTempDir();
  const std = makeTempDir();
  const strict = makeTempDir();
  try {
    const rLiteLocal = runCli(["init", liteLocal, "--mode", "local", "--tier", "lite", "--json"], tmpdir());
    assert.equal(rLiteLocal.status, 0, rLiteLocal.stderr || rLiteLocal.stdout);
    const jLiteLocal = JSON.parse(rLiteLocal.stdout);
    assert.equal(jLiteLocal.tier, "lite");
    assert.equal(jLiteLocal.mode, "local");
    assert.equal(existsSync(join(liteLocal, "docs/project/task-packet.example.json")), false);
    const cfgLiteLocal = JSON.parse(readFileSync(join(liteLocal, "ske.config.json"), "utf8"));
    assert.equal(cfgLiteLocal.tier, "lite");
    assert.equal(cfgLiteLocal.features.audit, false);
    assert.equal(cfgLiteLocal.features.e2e, false);
    assert.equal(cfgLiteLocal.gates.protectedBranchPolicy, "warn");

    const rLiteTeam = runCli(["init", liteTeam, "--mode", "team", "--tier", "lite", "--json"], tmpdir());
    assert.equal(rLiteTeam.status, 0, rLiteTeam.stderr || rLiteTeam.stdout);
    const cfgLiteTeam = JSON.parse(readFileSync(join(liteTeam, "ske.config.json"), "utf8"));
    assert.equal(cfgLiteTeam.mode, "team");
    assert.equal(cfgLiteTeam.tier, "lite");
    assert.equal(cfgLiteTeam.gates.protectedBranchPolicy, "block");

    const rStd = runCli(["init", std, "--tier", "standard", "--json"], tmpdir());
    assert.equal(rStd.status, 0, rStd.stderr || rStd.stdout);
    assert.equal(existsSync(join(std, "docs/project/task-packet-template.md")), false);
    assert.equal(existsSync(join(std, "docs/project/task-packet.example.json")), false);
    const cfgStd = JSON.parse(readFileSync(join(std, "ske.config.json"), "utf8"));
    assert.equal(cfgStd.tier, "standard");
    assert.equal(cfgStd.features.audit, true);
    assert.equal(cfgStd.features.e2e, true);
    assert.equal(cfgStd.gates.protectedBranchPolicy, "block");

    const rStrict = runCli(["init", strict, "--tier", "strict", "--json"], tmpdir());
    assert.equal(rStrict.status, 0, rStrict.stderr || rStrict.stdout);
    assert.equal(existsSync(join(strict, "docs/project/task-packet.example.json")), true);
    const cfgStrict = JSON.parse(readFileSync(join(strict, "ske.config.json"), "utf8"));
    assert.equal(cfgStrict.tier, "strict");
    assert.equal(cfgStrict.gates.protectedBranchPolicy, "block");
  } finally {
    rmSync(liteLocal, { recursive: true, force: true });
    rmSync(liteTeam, { recursive: true, force: true });
    rmSync(std, { recursive: true, force: true });
    rmSync(strict, { recursive: true, force: true });
  }
});
