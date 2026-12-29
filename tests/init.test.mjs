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

test("init preset=minimal creates only minimal files without internal dirs or robotics profile", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--preset", "minimal", "--json"], tmpdir());
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.preset, "minimal");
    assert.equal(json.dryRun, false);
    assert.deepEqual(
      json.created.sort(),
      [".handoff/DISCOVERY.md", ".handoff/STATE.md", "AGENTS.md", "GEMINI.md", "VERIFY.md", "docs/project/adr-stack-template.md", "ske.config.json"],
    );
    assert.deepEqual(json.skipped, []);
    assert.deepEqual(json.overwritten, []);

    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), false);
    assert.equal(existsSync(join(target, "tests")), false);
    assert.equal(existsSync(join(target, "docs/benchmarks")), false);
    assert.equal(existsSync(join(target, ".agents")), false);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.notEqual(cfg.domainProfile, "robotics");
    assert.equal(cfg.features.guard, true);
    assert.equal(cfg.features.secretScan, true);
    assert.equal(cfg.features.preflight, true);
    assert.equal(cfg.features.audit, false);
    assert.equal(cfg.features.e2e, false);

    const state = readFileSync(join(target, ".handoff/STATE.md"), "utf8");
    assert.doesNotMatch(state, /feat\/readme-i18n-mcp/);
    assert.match(state, /Preset: minimal/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init preset=standard includes task-packet-template with audit and e2e enabled", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--preset", "standard", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.preset, "standard");
    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), true);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.equal(cfg.domainProfile, "default");
    assert.equal(cfg.features.audit, true);
    assert.equal(cfg.features.e2e, true);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init preset=robotics sets domainProfile to robotics", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--preset", "robotics", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);

    assert.equal(json.ok, true);
    assert.equal(json.preset, "robotics");
    assert.equal(existsSync(join(target, "docs/project/task-packet-template.md")), true);

    const cfg = JSON.parse(readFileSync(join(target, "ske.config.json"), "utf8"));
    assert.equal(cfg.domainProfile, "robotics");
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

test("init rejects invalid preset with exit code 1", () => {
  const target = makeTempDir();
  try {
    const res = runCli(["init", target, "--preset", "invalid-preset"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /Invalid preset/i);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("init --profile hackathon/standard/robotics sets profile, files, and protectedBranchPolicy", () => {
  const hackLocal = makeTempDir();
  const hackTeam = makeTempDir();
  const std = makeTempDir();
  const robo = makeTempDir();
  try {
    const rHackLocal = runCli(["init", hackLocal, "--mode", "local", "--profile", "hackathon", "--json"], tmpdir());
    assert.equal(rHackLocal.status, 0, rHackLocal.stderr || rHackLocal.stdout);
    const jHackLocal = JSON.parse(rHackLocal.stdout);
    assert.equal(jHackLocal.profile, "hackathon");
    assert.equal(jHackLocal.mode, "local");
    assert.equal(existsSync(join(hackLocal, "docs/project/task-packet.example.json")), false);
    const cfgHackLocal = JSON.parse(readFileSync(join(hackLocal, "ske.config.json"), "utf8"));
    assert.equal(cfgHackLocal.profile, "hackathon");
    assert.equal(cfgHackLocal.features.audit, false);
    assert.equal(cfgHackLocal.features.e2e, false);
    assert.equal(cfgHackLocal.gates.protectedBranchPolicy, "warn");

    const rHackTeam = runCli(["init", hackTeam, "--mode", "team", "--profile", "hackathon", "--json"], tmpdir());
    assert.equal(rHackTeam.status, 0, rHackTeam.stderr || rHackTeam.stdout);
    const cfgHackTeam = JSON.parse(readFileSync(join(hackTeam, "ske.config.json"), "utf8"));
    assert.equal(cfgHackTeam.mode, "team");
    assert.equal(cfgHackTeam.profile, "hackathon");

    const rStd = runCli(["init", std, "--profile", "standard", "--json"], tmpdir());
    assert.equal(rStd.status, 0, rStd.stderr || rStd.stdout);
    assert.equal(existsSync(join(std, "docs/project/task-packet-template.md")), true);
    assert.equal(existsSync(join(std, "docs/project/task-packet.example.json")), true);
    const cfgStd = JSON.parse(readFileSync(join(std, "ske.config.json"), "utf8"));
    assert.equal(cfgStd.profile, "standard");
    assert.equal(cfgStd.features.audit, true);
    assert.equal(cfgStd.features.e2e, true);
    assert.equal(cfgStd.gates.protectedBranchPolicy, "block");

    const rRobo = runCli(["init", robo, "--profile", "robotics", "--json"], tmpdir());
    assert.equal(rRobo.status, 0, rRobo.stderr || rRobo.stdout);
    assert.equal(existsSync(join(robo, "docs/project/task-packet.example.json")), true);
    const cfgRobo = JSON.parse(readFileSync(join(robo, "ske.config.json"), "utf8"));
    assert.equal(cfgRobo.profile, "robotics");
    assert.equal(cfgRobo.domainProfile, "robotics");
    assert.equal(cfgRobo.gates.protectedBranchPolicy, "block");
  } finally {
    rmSync(hackLocal, { recursive: true, force: true });
    rmSync(hackTeam, { recursive: true, force: true });
    rmSync(std, { recursive: true, force: true });
    rmSync(robo, { recursive: true, force: true });
  }
});

test("init --preset emits deprecation hint and fails fast (exit 2) when conflicting with --profile", () => {
  const target = makeTempDir();
  try {
    const aliasRes = runCli(["init", target, "--preset", "minimal", "--json"], tmpdir());
    assert.equal(aliasRes.status, 0, aliasRes.stderr || aliasRes.stdout);
    assert.match(aliasRes.stderr, /DEPRECATION: --preset/);
    const json = JSON.parse(aliasRes.stdout);
    assert.equal(json.profile, "hackathon");
    assert.equal(json.preset, "minimal");

    const conflictRes = runCli(["init", target, "--profile", "robotics", "--preset", "minimal"], tmpdir());
    assert.equal(conflictRes.status, 2);
    assert.match(conflictRes.stderr, /Conflicting options/i);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});
