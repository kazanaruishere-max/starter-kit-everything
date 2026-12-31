// Regression tests for Fase 3 practical hardening & evergreen docs:
// 1. Fail-closed team CI template (`SKE_CLI_PATH`) and placeholder warning.
// 2. Windows/beginner diagnostics in `hooks.mjs` and `secret-scan.mjs` (preserving --json contract).
// 3. Expanded brownfield manifest/AI-LLM detection and registry-backed profile suggestions in `adopt.mjs`.
// 4. Always-loaded core immutability & <= 1200 token budget guardrail (shallow-checkout safe).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { generateCiWorkflows } from "../scripts/ci-templates.mjs";
import { runHooks } from "../scripts/commands/hooks.mjs";
import { adoptProject, formatAdoptReport } from "../scripts/intel/adopt.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function gitInit(root) {
  const init = spawnSync("git", ["init", "-b", "main", "-q"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  spawnSync("git", ["config", "user.email", "test@example.com"], { cwd: root });
  spawnSync("git", ["config", "user.name", "Test User"], { cwd: root });
}

function extractTeamCheckRunScript(yamlText) {
  const marker = "- name: SKE contract & secret check";
  const idx = yamlText.indexOf(marker);
  assert.ok(idx !== -1, "Missing 'SKE contract & secret check' step");
  const slice = yamlText.slice(idx);
  const match = slice.match(/run:\s*\|\r?\n([\s\S]*)$/);
  assert.ok(match, "Missing run block in 'SKE contract & secret check' step");
  const lines = match[1].split(/\r?\n/);
  const minIndent = lines
    .filter((l) => l.trim().length > 0)
    .reduce((min, l) => Math.min(min, l.match(/^ */)[0].length), Infinity);
  return lines.map((l) => l.slice(Math.min(l.length, minIndent))).join("\n").trim() + "\n";
}

test("Fix 1: ske-ci-team.yml fails closed when project-verify placeholder or SKE_CLI_PATH is unconfigured", () => {
  const teamYaml = readFileSync(join(REPO_ROOT, "templates/ci/ske-ci-team.yml"), "utf8");
  assert.match(teamYaml, /Project verification \(placeholder\)[\s\S]*::error::[\s\S]*exit 1/);
  assert.doesNotMatch(teamYaml, /Project verification \(placeholder\)[\s\S]*::warning::/);
  assert.doesNotMatch(teamYaml, /::warning::[^\n]*SKE_CLI_PATH/);
  assert.match(teamYaml, /::error::[^\n]*SKE_CLI_PATH/);
  assert.match(teamYaml, /\bexit 1\b/);

  const root = makeTempDir("ske-fase3-ci-");
  try {
    const res = generateCiWorkflows(root, { mode: "team", dryRun: true });
    assert.equal(res.ok, true, res.error);
    assert.ok(res.warnings.some((w) => w.includes("project-verify") && w.includes("SKE_CLI_PATH")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const shProbe = spawnSync("sh", ["-c", "exit 0"], { stdio: "ignore" });
  if (shProbe.status === 0) {
    const script = extractTeamCheckRunScript(teamYaml);

    const emptyRes = spawnSync("sh", ["-c", script], {
      env: { ...process.env, SKE_CLI: "" },
      encoding: "utf8",
    });
    assert.equal(emptyRes.status, 1, `expected exit 1 for empty SKE_CLI, got ${emptyRes.status}`);
    assert.match(emptyRes.stdout + emptyRes.stderr, /::error::.*SKE_CLI_PATH/);

    const missingPath = join(tmpdir(), "ske-definitely-missing-cli-12345.mjs");
    const missingRes = spawnSync("sh", ["-c", script], {
      env: { ...process.env, SKE_CLI: missingPath },
      encoding: "utf8",
    });
    assert.equal(missingRes.status, 1, `expected exit 1 for missing SKE_CLI, got ${missingRes.status}`);
    assert.match(missingRes.stdout + missingRes.stderr, /::error::.*SKE_CLI_PATH/);
  }
});

test("Fix 2: runHooks installs hooksPath and reports accurate Windows/tool diagnostics", () => {
  const root = makeTempDir("ske-fase3-hooks-");
  const nonGit = makeTempDir("ske-fase3-nongit-");
  try {
    gitInit(root);

    // Case A: sh and gitleaks missing on Windows
    const logsA = [];
    const warnsA = [];
    const codeA = runHooks(root, true, {
      platform: "win32",
      probe: (cmd) => cmd === "node",
      log: (m) => logsA.push(m),
      warn: (m) => warnsA.push(m),
    });
    assert.equal(codeA, 0);
    const configured = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
    assert.equal(configured.stdout.trim(), "hooks");
    assert.ok(logsA.some((m) => m.includes("node=ok sh=missing gitleaks=missing")));
    assert.ok(warnsA.some((m) => m.includes("Git Bash") && m.includes("PATH")));
    assert.ok(warnsA.some((m) => m.includes("node-regex-fallback") && m.includes("gitleaks/gitleaks") && m.includes("SKE_STRICT_PRECOMMIT=1")));

    // Case B: all tools available
    const logsB = [];
    const warnsB = [];
    const codeB = runHooks(root, false, {
      platform: "win32",
      probe: () => true,
      log: (m) => logsB.push(m),
      warn: (m) => warnsB.push(m),
    });
    assert.equal(codeB, 0);
    assert.ok(logsB.some((m) => m.includes("node=ok sh=ok gitleaks=ok")));
    assert.equal(warnsB.length, 0);

    // Case C: node missing + non-Windows sh missing
    const warnsC = [];
    const codeC = runHooks(root, false, {
      platform: "linux",
      probe: () => false,
      log: () => {},
      warn: (m) => warnsC.push(m),
    });
    assert.equal(codeC, 0);
    assert.ok(warnsC.some((m) => m.includes("'node' not found")));
    assert.ok(warnsC.some((m) => m.includes("POSIX 'sh' not found") && !m.includes("Git Bash")));

    // Case D: git config fails outside a git repo
    const errsD = [];
    const codeD = runHooks(nonGit, true, {
      probe: () => true,
      log: () => {},
      warn: () => {},
      error: (m) => errsD.push(m),
    });
    assert.equal(codeD, 2);
    assert.ok(errsD.some((m) => m.includes("git config failed")));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(nonGit, { recursive: true, force: true });
  }
});

test("Fix 2: secret-scan fallback gives clear guidance in text mode and keeps stderr empty in --json mode", () => {
  const root = makeTempDir("ske-fase3-sec-");
  try {
    writeRel(root, "src/clean.js", "export const healthy = true;\n");
    const envNoGitleaks = { ...process.env, PATH: dirname(process.execPath) };

    const textRes = spawnSync(process.execPath, [SKE_BIN, "secret-scan", root], {
      cwd: REPO_ROOT,
      env: envNoGitleaks,
      encoding: "utf8",
    });
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stderr, /gitleaks not installed/);
    assert.match(textRes.stderr, /gitleaks\/gitleaks/);
    assert.match(textRes.stderr, /--json/);

    const jsonRes = spawnSync(process.execPath, [SKE_BIN, "secret-scan", root, "--json"], {
      cwd: REPO_ROOT,
      env: envNoGitleaks,
      encoding: "utf8",
    });
    assert.equal(jsonRes.status, 0, jsonRes.stderr);
    assert.equal(Buffer.byteLength(jsonRes.stderr, "utf8"), 0, "stderrBytes must be 0 in --json mode");
    const payload = JSON.parse(jsonRes.stdout);
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.ok, true);
    assert.equal(payload.engine, "node-regex-fallback");
    assert.equal(payload.fallbackReason, "gitleaks not installed");
    assert.ok(Array.isArray(payload.warnings) && payload.warnings.length > 0);
    assert.deepEqual(payload.findings, []);

    // Dynamically assemble synthetic secret so static scanners do not flag this test file.
    const synthToken = ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
    writeRel(root, "src/leak.js", `export const token = "${synthToken}";\n`);
    const leakRes = spawnSync(process.execPath, [SKE_BIN, "secret-scan", root, "--json"], {
      cwd: REPO_ROOT,
      env: envNoGitleaks,
      encoding: "utf8",
    });
    assert.equal(leakRes.status, 1, "secret-scan --json must fail closed on finding");
    assert.equal(Buffer.byteLength(leakRes.stderr, "utf8"), 0);
    const leakPayload = JSON.parse(leakRes.stdout);
    assert.equal(leakPayload.ok, false);
    assert.ok(leakPayload.findings.length >= 1);
    assert.ok(!leakRes.stdout.includes(synthToken), "raw synthetic token must be masked");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: adopt detects requirements/uv.lock + AI/LLM, keeps plain CMake non-robotics, suggests valid profiles, and skips ignored dirs/symlinks", () => {
  const pyAiRoot = makeTempDir("ske-fase3-adopt-py-");
  const cmakeRoot = makeTempDir("ske-fase3-adopt-cmake-");
  const polyRoot = makeTempDir("ske-fase3-adopt-poly-");
  const outsideRoot = makeTempDir("ske-fase3-adopt-outside-");
  try {
    const registry = JSON.parse(readFileSync(join(REPO_ROOT, "docs/registry/project-profiles.json"), "utf8"));
    const validProfileIds = new Set(registry.profiles.map((p) => p.id));

    // 1. Python requirements.txt + uv.lock + AI/LLM + ignored dirs + optional symlink
    writeRel(pyAiRoot, "requirements.txt", "# app deps\nopenai>=1.0.0\n");
    writeRel(pyAiRoot, "uv.lock", '[[package]]\nname = "langgraph"\nversion = "0.2.0"\n');
    writeRel(pyAiRoot, "node_modules/fake/package.json", JSON.stringify({ dependencies: { "@google/genai": "1.0.0" } }));
    writeRel(pyAiRoot, ".venv/requirements.txt", "anthropic>=0.1.0\n");
    writeRel(pyAiRoot, "venv/requirements.txt", "llama-index>=0.10.0\n");
    writeRel(outsideRoot, "requirements.txt", "mcp>=1.0.0\n");
    let symlinkCreated = false;
    try {
      symlinkSync(join(outsideRoot, "requirements.txt"), join(pyAiRoot, "requirements-link.txt"));
      symlinkCreated = true;
    } catch {
      // Unprivileged Windows environments may disallow file symlinks; skip only symlink assertion.
    }

    const pyReport = adoptProject(pyAiRoot);
    assert.ok(pyReport.summary.manifests.some((m) => m.path === "requirements.txt" && m.ecosystem === "python"));
    assert.ok(pyReport.summary.manifests.some((m) => m.path === "uv.lock" && m.ecosystem === "python"));
    assert.equal(pyReport.aiLlmAdvisory?.detected, true);
    assert.ok(pyReport.aiLlmAdvisory.signals.includes("openai"));
    assert.ok(pyReport.aiLlmAdvisory.signals.includes("langgraph"));
    assert.ok(!pyReport.aiLlmAdvisory.signals.includes("@google/genai"), "node_modules must be skipped");
    assert.ok(!pyReport.aiLlmAdvisory.signals.includes("anthropic"), ".venv must be skipped");
    assert.ok(!pyReport.aiLlmAdvisory.signals.includes("llama-index"), "venv must be skipped");
    if (symlinkCreated) {
      assert.ok(!pyReport.aiLlmAdvisory.signals.includes("mcp"), "symlinks must be skipped");
    }
    const pyText = formatAdoptReport(pyReport);
    assert.match(pyText, /AI\/LLM advisory:/);
    assert.match(pyText, /requirements\.txt \(python\)/);

    // 2. Plain non-robotics CMakeLists.txt must NOT trigger robotics
    writeRel(cmakeRoot, "CMakeLists.txt", "cmake_minimum_required(VERSION 3.20)\nproject(math_lib)\nadd_library(math_lib src/math.cpp)\n");
    writeRel(cmakeRoot, "src/math.cpp", "int add(int a, int b) { return a + b; }\n");
    const cmakeReport = adoptProject(cmakeRoot);
    assert.equal(cmakeReport.domainProfile, undefined);
    assert.equal(cmakeReport.robotics, undefined);
    assert.ok(cmakeReport.summary.manifests.some((m) => m.path === "CMakeLists.txt" && m.ecosystem === "cmake"));
    assert.ok(!formatAdoptReport(cmakeReport).includes("colcon test"));

    // 3. Polyglot repo suggests only valid registry IDs
    writeRel(polyRoot, "package.json", JSON.stringify({
      name: "poly-app",
      dependencies: { react: "^18.0.0", "better-auth": "^1.0.0" },
    }, null, 2));
    writeRel(polyRoot, "Cargo.toml", '[package]\nname = "engine"\nversion = "0.1.0"\n');
    writeRel(polyRoot, "src/app.tsx", "export function App() { return null; }\n");
    writeRel(polyRoot, "src/main.rs", "fn main() {}\n");
    const polyReport = adoptProject(polyRoot);
    const suggestedIds = polyReport.suggestedProfiles.map((p) => p.id);
    assert.ok(suggestedIds.includes("high-assurance-polyglot"), `expected high-assurance-polyglot in ${suggestedIds}`);
    assert.ok(suggestedIds.includes("web-app"), `expected web-app in ${suggestedIds}`);
    assert.ok(suggestedIds.includes("auth-better-auth"), `expected auth-better-auth in ${suggestedIds}`);
    for (const id of suggestedIds) {
      assert.ok(validProfileIds.has(id), `suggested unknown project-profile id '${id}'`);
    }
    assert.match(formatAdoptReport(polyReport), /Suggested project profiles:/);
  } finally {
    rmSync(pyAiRoot, { recursive: true, force: true });
    rmSync(cmakeRoot, { recursive: true, force: true });
    rmSync(polyRoot, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test("always-loaded core files remain +0 bytes changed and ske check budget <= 1200", () => {
  const coreFiles = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", "templates/core-instructions.json"];
  const baseRef = ["origin/main", "main"].find((ref) =>
    spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: REPO_ROOT, encoding: "utf8" }).status === 0,
  );

  if (baseRef) {
    const diff = spawnSync("git", ["diff", baseRef, "--", ...coreFiles], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(diff.status, 0, diff.stderr);
    assert.equal(diff.stdout, "", `core files modified vs ${baseRef}`);
  } else {
    const status = spawnSync("git", ["status", "--short", "--", ...coreFiles], { cwd: REPO_ROOT, encoding: "utf8" });
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.stdout.trim(), "", "core files modified in working tree");
  }

  const chk = spawnSync(process.execPath, [SKE_BIN, "check"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  const m = chk.stdout.match(/budget:\s*total\s*~(\d+)\s*\/\s*2000\s*tokens/);
  assert.ok(m, `missing token budget line in:\n${chk.stdout}`);
  const tokens = Number.parseInt(m[1], 10);
  assert.ok(tokens > 0 && tokens <= 1200, `expected 0 < tokens <= 1200, got ${tokens}`);
});
