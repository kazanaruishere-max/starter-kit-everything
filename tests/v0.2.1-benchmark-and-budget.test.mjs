import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBenchmarkFile, formatMarkdownReport } from "../scripts/benchmark-report.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

function read(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}

function makeRun(overrides = {}) {
  return {
    schemaVersion: 1,
    runId: "GF-01-A-1",
    taskId: "GF-01",
    category: "greenfield-mvp",
    group: "A",
    status: "VERIFIED",
    harness: "opencode",
    harnessVersion: "1.0.0",
    model: "test-model",
    modelVersion: "2026-12",
    snapshotId: "greenfield-01-v1",
    baseCommit: "614b0b5194b3f39ca117419206f81ee63deabd93",
    verified_task_success: true,
    quality_score: 85,
    input_tokens: 1000,
    output_tokens: 500,
    cached_tokens: 200,
    wall_clock_ms: 12000,
    tool_calls: 6,
    human_interventions: 0,
    regressions: 0,
    scope_violations: 0,
    recovery_rate: null,
    evidencePath: "benchmarks/v0.2.0/raw/GF-01-A-1.log",
    ...overrides,
  };
}

test("CHANGELOG.md promotes v0.2.0 out of [Unreleased] and documents core features", () => {
  const changelog = read("CHANGELOG.md");
  const unreleasedIdx = changelog.indexOf("## [Unreleased]");
  const v020Idx = changelog.indexOf("## [0.2.0]");
  assert.ok(unreleasedIdx !== -1, "Missing [Unreleased] section");
  assert.ok(v020Idx > unreleasedIdx, "Missing [0.2.0] release section after [Unreleased]");

  const unreleasedBlock = changelog.slice(unreleasedIdx, v020Idx);
  assert.ok(!unreleasedBlock.includes("target `v0.2.0`"), "v0.2.0 should no longer be targeted as Unreleased");

  const v020Block = changelog.slice(v020Idx);
  assert.ok(v020Block.includes("ske docs"), "Missing ske docs in 0.2.0 entry");
  assert.ok(v020Block.includes("ske next"), "Missing ske next in 0.2.0 entry");
  assert.ok(v020Block.includes("realpathSync"), "Missing realpathSync fix in 0.2.0 entry");
});

test("README.md and docs/i18n/id/README.md highlight ske docs, ske next, private flag, and UNVERIFIED benchmark", () => {
  for (const rel of ["README.md", "docs/i18n/id/README.md"]) {
    const content = read(rel);
    assert.ok(content.includes("ske docs"), `${rel} missing ske docs`);
    assert.ok(content.includes("ske next"), `${rel} missing ske next`);
    assert.ok(content.includes("npm link"), `${rel} missing AI agent install instructions`);
    assert.ok(content.includes('"private": true'), `${rel} missing private distribution note`);
    assert.ok(content.includes("UNVERIFIED") && content.includes("PENDING"), `${rel} missing honest benchmark status`);
    // Confirm ske docs & ske next appear in the upper portion (first 85 lines)
    const upper = content.split(/\r?\n/).slice(0, 85).join("\n");
    assert.ok(upper.includes("ske docs"), `${rel} should surface ske docs near the top`);
    assert.ok(upper.includes("ske next"), `${rel} should surface ske next near the top`);
  }
});

test("always-loaded token budget invariant matches ske check formula (<= 2000 and no bloat)", () => {
  const ALWAYS_LOADED = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  const cfg = JSON.parse(read("ske.config.json"));
  const maxTokens = cfg.budget.alwaysLoadedMaxTokens;
  let total = 0;
  for (const rel of ALWAYS_LOADED) {
    const text = read(rel);
    total += Math.round(text.length / 4);
  }
  assert.ok(total <= maxTokens, `Always-loaded tokens ${total} exceed configured max ${maxTokens}`);
  assert.ok(total <= 2000, `Always-loaded tokens ${total} exceed invariant 2000`);
  assert.ok(total <= 1650, `Always-loaded tokens ${total} grew above v0.2.0 baseline 1650`);
});

test("3-layer reference docs, JSON schemas, and v0.2.0 baseline freeze are valid and honest", () => {
  const refDocs = [
    "docs/references/extension-resolution.md",
    "docs/references/review-protocol.md",
    "docs/references/task-isolation.md",
    "docs/references/benchmark-protocol.md",
  ];
  for (const rel of refDocs) {
    assert.ok(existsSync(join(ROOT, rel)), `Missing reference doc: ${rel}`);
    assert.ok(read(rel).trim().length > 200, `Reference doc too short: ${rel}`);
  }

  const schemaFiles = [
    "docs/schemas/benchmark-run.schema.json",
    "docs/schemas/benchmark-baseline.schema.json",
    "docs/schemas/extension-manifest.schema.json",
    "docs/schemas/review-bundle.schema.json",
    "docs/schemas/task-lease.schema.json",
  ];
  for (const rel of schemaFiles) {
    const parsed = JSON.parse(read(rel));
    assert.equal(parsed.$schema, "https://json-schema.org/draft/2020-12/schema", `${rel} wrong $schema`);
  }
  assert.equal(
    JSON.parse(read("docs/schemas/extension-manifest.schema.json"))["x-status"],
    "implemented-v0.3.0-phase1",
    "docs/schemas/extension-manifest.schema.json should reflect v0.3.0 Phase 1 implementation status",
  );
  assert.equal(
    JSON.parse(read("docs/schemas/review-bundle.schema.json"))["x-status"],
    "implemented-v0.3.0-phase2",
    "docs/schemas/review-bundle.schema.json should reflect v0.3.0 Phase 2 implementation status",
  );
  assert.equal(
    JSON.parse(read("docs/schemas/task-lease.schema.json"))["x-status"],
    "implemented-v0.3.0-phase3",
    "docs/schemas/task-lease.schema.json should reflect v0.3.0 Phase 3 implementation status",
  );

  const baseline = JSON.parse(read("benchmarks/v0.2.0/baseline.json"));
  assert.match(baseline.commitSha, /^[0-9a-f]{40}$/);
  assert.ok(["UNVERIFIED", "PENDING"].includes(baseline.status));
  assert.deepEqual(baseline.runs, []);
  const res = validateBenchmarkFile(baseline);
  assert.equal(res.ok, true, `Baseline failed validation: ${res.errors.join("; ")}`);
});

test("benchmark-report validates runs, computes metrics/spreads, handles zero successes and null cached_tokens", () => {
  const runs = [
    makeRun({ runId: "GF-01-A-1", group: "A", verified_task_success: true, input_tokens: 1000, output_tokens: 500, cached_tokens: null, wall_clock_ms: 10000 }),
    makeRun({ runId: "GF-02-A-1", taskId: "GF-02", group: "A", verified_task_success: false, status: "FAILED", input_tokens: 2000, output_tokens: 500, cached_tokens: null, wall_clock_ms: 20000, regressions: 1, scope_violations: 2 }),
    makeRun({ runId: "GF-01-B-1", group: "B", verified_task_success: false, status: "FAILED", input_tokens: 800, output_tokens: 200, cached_tokens: 100, wall_clock_ms: 8000 }),
  ];

  const res = validateBenchmarkFile({ schemaVersion: 1, runs });
  assert.equal(res.ok, true, `Unexpected errors: ${res.errors.join("; ")}`);

  const groupA = res.summary.byGroup.A;
  assert.equal(groupA.totalTasks, 2);
  assert.equal(groupA.passedVerifiedTasks, 1);
  assert.equal(groupA.verifiedSuccessRate, 50);
  assert.equal(groupA.totalTokens, 4000);
  assert.equal(groupA.cachedTokensTotal, null);
  assert.equal(groupA.tokenPerVerifiedSuccess, 4000);
  assert.equal(groupA.wallClockMs.min, 10000);
  assert.equal(groupA.wallClockMs.median, 15000);
  assert.equal(groupA.wallClockMs.max, 20000);
  assert.equal(groupA.regressions, 1);
  assert.equal(groupA.scopeViolations, 2);

  // Zero verified successes must return null, never NaN/Infinity
  const groupB = res.summary.byGroup.B;
  assert.equal(groupB.passedVerifiedTasks, 0);
  assert.equal(groupB.verifiedSuccessRate, 0);
  assert.equal(groupB.tokenPerVerifiedSuccess, null);

  const md = formatMarkdownReport(res);
  assert.ok(md.includes("| A | 2 | 0 | 50% | 4000 | 4000 |"));
  assert.ok(md.includes("| B | 1 | 0 | 0% | 1000 | N/A |"));
});

test("benchmark-report rejects mismatched harness, model, or snapshot across compared pairs", () => {
  const mismatchHarness = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "GF-01-A-1", group: "A", harness: "opencode" }),
      makeRun({ runId: "GF-01-B-1", group: "B", harness: "claude-code" }),
    ],
  });
  assert.equal(mismatchHarness.ok, false);
  assert.ok(mismatchHarness.errors.some((e) => e.includes("Mismatched harness")));

  const mismatchModel = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "GF-01-A-1", group: "A", model: "model-x" }),
      makeRun({ runId: "GF-01-C-1", group: "C", model: "model-y" }),
    ],
  });
  assert.equal(mismatchModel.ok, false);
  assert.ok(mismatchModel.errors.some((e) => e.includes("Mismatched model")));

  const mismatchSnapshot = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "GF-01-A-1", group: "A", snapshotId: "snap-1" }),
      makeRun({ runId: "GF-01-B-1", group: "B", snapshotId: "snap-2" }),
    ],
  });
  assert.equal(mismatchSnapshot.ok, false);
  assert.ok(mismatchSnapshot.errors.some((e) => e.includes("Mismatched snapshotId")));
});
