import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function makeTempDir(prefix = "ske-pr9-test-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function approxTokens(text) {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

test("PR-9.1: core instructions & rendered adapters enforce human-first voice, Project Plan gate, plain-language Tier C, and budget <= 2000", () => {
  const core = JSON.parse(readFileSync(join(REPO_ROOT, "templates/core-instructions.json"), "utf8"));
  assert.ok(core.autonomy?.humanApproval);
  assert.match(core.autonomy.humanApproval, /plain language/i);
  assert.match(core.autonomy.humanApproval, /--approve-tier-c --approval-note/);

  const agents = readFileSync(join(REPO_ROOT, "AGENTS.md"), "utf8");
  const gemini = readFileSync(join(REPO_ROOT, "GEMINI.md"), "utf8");
  const claude = readFileSync(join(REPO_ROOT, "CLAUDE.md"), "utf8");
  const state = readFileSync(join(REPO_ROOT, ".handoff/STATE.md"), "utf8");

  assert.match(agents, /Human-first voice/i);
  assert.match(agents, /Project Plan gate/i);
  assert.match(agents, /plain language/i);
  assert.match(agents, /Never add `--approve-tier-c` yourself/i);

  assert.match(gemini, /Avoid SKE jargon/i);
  assert.match(gemini, /Project Plan/i);
  assert.match(gemini, /plain language/i);

  assert.match(claude, /Avoid SKE jargon/i);
  assert.match(claude, /Project Plan/i);
  assert.match(claude, /plain language/i);

  const totalTokens = approxTokens(agents) + approxTokens(gemini) + approxTokens(claude) + approxTokens(state);
  assert.ok(totalTokens <= 2000, `Always-loaded token budget exceeded: ${totalTokens} > 2000`);
});

test("PR-9.2: ske init --mode local on non-git dir prints HINT with ske sync before git add", () => {
  const target = makeTempDir();
  try {
    const res = runSke(["init", target, "--mode", "local", "--profile", "standard"], tmpdir());
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const hintLine = res.stdout.split(/\r?\n/).find((l) => l.includes("HINT:"));
    assert.ok(hintLine, `Expected HINT line in stdout:\n${res.stdout}`);

    const gitInitIdx = hintLine.indexOf("git init");
    const syncIdx = hintLine.indexOf("ske sync");
    const gitAddIdx = hintLine.indexOf("git add");
    assert.ok(gitInitIdx !== -1, `HINT should mention git init: ${hintLine}`);
    assert.ok(syncIdx !== -1, `HINT should mention ske sync: ${hintLine}`);
    assert.ok(gitAddIdx !== -1, `HINT should mention git add: ${hintLine}`);
    assert.ok(gitInitIdx < syncIdx && syncIdx < gitAddIdx, `HINT order must be git init -> ske sync -> git add: ${hintLine}`);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("PR-9.3: README.md and docs/i18n/id/README.md include AI-agent copy-paste prompt and honest Verification table", () => {
  const enReadme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
  const idReadme = readFileSync(join(REPO_ROOT, "docs/i18n/id/README.md"), "utf8");

  for (const [label, content] of [["README.md", enReadme], ["docs/i18n/id/README.md", idReadme]]) {
    assert.match(content, /private:\s*true|"private":\s*true/i, `${label} must note private: true`);
    assert.match(content, /npm link/i, `${label} prompt/quick start must mention npm link`);
    assert.match(content, /ske init/i, `${label} must mention ske init`);
    assert.match(content, /Verification & Current Status|Verifikasi & Status Saat Ini/i, `${label} must include inline verification table`);
    assert.match(content, /UNVERIFIED/, `${label} must honestly mark LLM token-savings benchmark as UNVERIFIED`);
    assert.match(content, /token-log-template\.md/, `${label} must link token-log-template.md`);
  }
});
