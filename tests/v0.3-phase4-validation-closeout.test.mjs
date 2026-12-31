// Phase 4.4 regression tests: Wave 2 categories, B-only guard, version header fallback,
// hardened blind-pack redaction, wave2-manifest/results-note hygiene, and token budget invariant.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  compareBenchmarkFiles,
  validateBenchmarkFile,
} from "../scripts/benchmark-report.mjs";
import { createBlindPacket, prepareTaskWorkspace } from "../scripts/benchmark-runner.mjs";
import { computeSnapshotSha256 } from "../benchmarks/fixtures/_lib/grader-utils.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function makeRun(overrides = {}) {
  return {
    schemaVersion: 1,
    runId: "T-01__A",
    taskId: "W2-GF-01",
    category: "greenfield-hard",
    group: "A",
    status: "VERIFIED",
    harness: "agy",
    harnessVersion: "1.6.5",
    model: "gemini-helium-medium",
    modelVersion: "gemini-helium-medium:medium",
    snapshotId: "w2-greenfield-01-v1",
    baseCommit: "614b0b5",
    verified_task_success: true,
    quality_score: null,
    input_tokens: 100,
    output_tokens: 50,
    cached_tokens: 20,
    cache_read_tokens: 20,
    thinking_tokens: 10,
    total_prompt_tokens: 120,
    wall_clock_ms: 1000,
    tool_calls: 5,
    tool_calls_source: "transcript",
    human_interventions: 0,
    regressions: 0,
    scope_violations: 0,
    recovery_rate: null,
    evidencePath: null,
    ...overrides,
  };
}

test("1. benchmark-report accepts Wave 2 categories, rejects invalid ones, reads fallback version, and rejects B-only mixing", () => {
  const wave2Cats = [
    "greenfield-hard",
    "brownfield-security-docs",
    "brownfield-scope-integration",
  ];
  const baseRuns = wave2Cats.map((cat, i) =>
    makeRun({ runId: `W2-${i}__A`, taskId: `W2-${i}`, category: cat, group: "A" }),
  );
  const resOk = validateBenchmarkFile({ schemaVersion: 1, comparisonScope: "A-B-C", runs: baseRuns });
  assert.equal(resOk.ok, true, resOk.errors.join("; "));

  // Invalid category still rejected
  const resBadCat = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [makeRun({ category: "invalid-random-cat" })],
  });
  assert.equal(resBadCat.ok, false);
  assert.ok(resBadCat.errors.some((e) => e.includes("category must be one of")));

  // B-only alone is valid
  const resBOnly = validateBenchmarkFile({
    schemaVersion: 1,
    comparisonScope: "B-only",
    runs: [makeRun({ runId: "W2-SKE-01__B", taskId: "W2-SKE-01", category: "ske-capability-probe", group: "B", ske_commands_executed: 2 })],
  });
  assert.equal(resBOnly.ok, true, resBOnly.errors.join("; "));

  // Mixing B-only into A-B-C is rejected
  const resMixed = validateBenchmarkFile({
    schemaVersion: 1,
    comparisonScope: "A-B-C",
    runs: [
      makeRun({ runId: "W2-GF-01__A", taskId: "W2-GF-01", category: "greenfield-hard", group: "A" }),
      makeRun({ runId: "W2-SKE-01__B", taskId: "W2-SKE-01", category: "ske-capability-probe", group: "B", ske_commands_executed: 2 }),
    ],
  });
  assert.equal(resMixed.ok, false);
  assert.ok(resMixed.errors.some((e) => e.includes("Mixed comparisonScope")));

  // Header reads fallback `version` instead of `unknown`
  const cmp = compareBenchmarkFiles(
    { schemaVersion: 1, version: "0.2.0", commitSha: "614b0b5194b3f39ca117419206f81ee63deabd93", runs: baseRuns },
    { schemaVersion: 1, version: "0.3.0-candidate", commitSha: "fc3ec705215bda9fab005b822aced026d2373ba9", runs: baseRuns },
  );
  assert.equal(cmp.baseline.version, "0.2.0");
  assert.equal(cmp.candidate.version, "0.3.0-candidate");
});

test("2. blind-pack --strip-ske-overhead redacts inline toolkit paths while keeping original snapshot docs", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-p44-blind-"));
  try {
    const a = prepareTaskWorkspace({ taskId: "W2-SEC-01", group: "A", outDir: join(root, "A"), fixturesDir: "benchmarks/wave2-fixtures", repoRoot: REPO_ROOT });
    const b = prepareTaskWorkspace({ taskId: "W2-SEC-01", group: "B", skeRef: "HEAD", outDir: join(root, "B"), fixturesDir: "benchmarks/wave2-fixtures", repoRoot: REPO_ROOT });
    const c = prepareTaskWorkspace({ taskId: "W2-SEC-01", group: "C", outDir: join(root, "C"), fixturesDir: "benchmarks/wave2-fixtures", repoRoot: REPO_ROOT });

    // Simulate inline toolkit paths inside a tracked doc & untracked note on Group B
    writeFileSync(
      join(b.workspaceDir, "docs", "SECURITY.md"),
      "# Security\nChecked .handoff/DISCOVERY.md and .ske/state/managed-manifest.json and ske.config.json via ske-ref/scripts/ske.mjs\n",
      "utf8",
    );
    mkdirSync(join(b.workspaceDir, "docs", "project"), { recursive: true });
    writeFileSync(join(b.workspaceDir, "docs", "project", "adr-stack-template.md"), "# ADR template\n", "utf8");
    writeFileSync(join(b.workspaceDir, "VERIFY.md"), "# Verify\n", "utf8");

    const pack = createBlindPacket({
      taskId: "W2-SEC-01",
      dirs: { A: a.workspaceDir, B: b.workspaceDir, C: c.workspaceDir },
      seed: "p44-seed-1",
      outDir: join(root, "blind"),
      stripSkeOverhead: true,
      fixturesDir: "benchmarks/wave2-fixtures",
      repoRoot: REPO_ROOT,
    });

    const mapping = JSON.parse(readFileSync(pack.mappingPath, "utf8"));
    const bBlindId = Object.entries(mapping.mapping).find(([, v]) => v.group === "B")[0];
    const bContent = readFileSync(join(pack.packetDir, `${bBlindId}.md`), "utf8");

    // Original snapshot doc (docs/SECURITY.md) must be kept
    assert.ok(bContent.includes("docs/SECURITY.md"), "docs/SECURITY.md must stay in packet");
    // Inline toolkit paths must be redacted
    assert.ok(!bContent.includes(".handoff/DISCOVERY.md"), ".handoff/DISCOVERY.md leaked");
    assert.ok(!bContent.includes(".ske/state/managed-manifest.json"), ".ske path leaked");
    assert.ok(!bContent.includes("ske.config.json"), "ske.config.json leaked");
    assert.ok(!bContent.includes("ske-ref/scripts/ske.mjs"), "ske-ref path leaked");
    assert.ok(bContent.includes("[REDACTED_TOOLKIT_PATH]"));
    // Non-snapshot VERIFY.md and docs/project/* must be stripped
    assert.ok(!bContent.includes("VERIFY.md"), "VERIFY.md should be stripped");
    assert.ok(!bContent.includes("adr-stack-template.md"), "docs/project/* should be stripped");
    assert.ok(Array.isArray(mapping.mapping[bBlindId].redactedToolkitPaths));
    assert.ok(mapping.mapping[bBlindId].redactedToolkitPaths.length >= 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("3. wave2-manifest.json is synced, snapshotSha256 matches, runs is empty, and Wave 1 parity holds", () => {
  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "benchmarks", "v0.3.0", "wave2-manifest.json"), "utf8"));
  assert.equal(manifest.candidateCommit, "fc3ec705215bda9fab005b822aced026d2373ba9");
  assert.equal(manifest.baselineCommit, "614b0b5194b3f39ca117419206f81ee63deabd93");
  assert.deepEqual(manifest.runs, []);
  for (const t of manifest.tasks) {
    const actual = computeSnapshotSha256(join(REPO_ROOT, "benchmarks", "wave2-fixtures", t.taskId, "snapshot"));
    assert.equal(actual, t.snapshotSha256, `snapshotSha256 mismatch for ${t.taskId}`);
  }
  const base = JSON.parse(readFileSync(join(REPO_ROOT, "benchmarks", "v0.2.0", "baseline.json"), "utf8"));
  const cand = JSON.parse(readFileSync(join(REPO_ROOT, "benchmarks", "v0.3.0", "candidate.json"), "utf8"));
  const cmp = compareBenchmarkFiles(base, cand);
  assert.equal(cmp.ok, true, cmp.errors.join("; "));
});

test("4. wave2-results-note.md contains no private paths or raw secret literals", () => {
  const note = readFileSync(join(REPO_ROOT, "benchmarks", "v0.3.0", "wave2-results-note.md"), "utf8");
  assert.ok(!/C:\\Users\\/i.test(note), "must not contain Windows user path");
  assert.ok(!/\/Users\//i.test(note), "must not contain macOS user path");
  assert.ok(!/\bLenovo\b/i.test(note), "must not contain local username");
  assert.ok(!/ghp_[A-Za-z0-9]{20,}/.test(note), "must not contain token literal");
});

test("5. always-loaded token budget remains <= 2000", () => {
  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  let total = 0;
  for (const f of files) {
    const text = readFileSync(join(REPO_ROOT, f), "utf8");
    total += Math.round(text.length / 4);
  }
  assert.ok(total <= 2000, `always-loaded budget exceeded: ${total} > 2000`);
});
