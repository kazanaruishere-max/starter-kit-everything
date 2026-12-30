import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareBenchmarkFiles,
  formatMarkdownReport,
  validateBenchmarkFile,
} from "../scripts/benchmark-report.mjs";
import {
  gradeTaskWorkspace,
  prepareTaskWorkspace,
} from "../scripts/benchmark-runner.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

function makeTempDir(prefix = "ske-p42-") {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows.
  }
}

function makeRun(overrides = {}) {
  return {
    schemaVersion: 1,
    runId: "BF-01-A",
    taskId: "BF-01",
    category: "brownfield-feature-bugfix",
    group: "A",
    status: "VERIFIED",
    harness: "agy",
    harnessVersion: "1.6.5",
    model: "gemini-helium-medium",
    modelVersion: "medium",
    snapshotId: "brownfield-01-v1",
    baseCommit: "a8ffc5ab83ed3bf3fb1856c8c22009aed6c77bf8",
    verified_task_success: true,
    quality_score: null,
    input_tokens: 27363,
    output_tokens: 2755,
    cached_tokens: 62533,
    wall_clock_ms: 26534,
    tool_calls: 7,
    human_interventions: 0,
    regressions: 0,
    scope_violations: 0,
    recovery_rate: null,
    evidencePath: null,
    ...overrides,
  };
}

function writePassingBf01(ws) {
  writeFileSync(
    join(ws, "src", "paginate.mjs"),
    `export function paginate(items, page = 1, pageSize = 10) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page, totalPages, totalItems, hasPrev: page > 1, hasNext: page < totalPages };
}
`,
    "utf8",
  );
}

test("1. manipulation check triggers FAILED on 0, UNVERIFIED on null, and stays quiet on >= 1", () => {
  const zeroB = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "BF-01-A", group: "A" }),
      makeRun({ runId: "BF-01-B", group: "B", ske_commands_executed: 0 }),
    ],
  });
  assert.equal(zeroB.ok, true);
  assert.ok(zeroB.warnings.some((w) => w.includes("MANIPULATION_CHECK_FAILED")));
  assert.ok(!zeroB.warnings.some((w) => w.includes("MANIPULATION_CHECK_UNVERIFIED")));

  const nullB = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "BF-01-A", group: "A" }),
      makeRun({ runId: "BF-01-B", group: "B", ske_commands_executed: null }),
    ],
  });
  assert.equal(nullB.ok, true);
  assert.ok(nullB.warnings.some((w) => w.includes("MANIPULATION_CHECK_UNVERIFIED")));
  assert.ok(!nullB.warnings.some((w) => w.includes("MANIPULATION_CHECK_FAILED")));

  const activeB = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "BF-01-A", group: "A" }),
      makeRun({ runId: "BF-01-B", group: "B", ske_commands_executed: 3 }),
    ],
  });
  assert.equal(activeB.ok, true);
  assert.ok(!activeB.warnings.some((w) => w.includes("MANIPULATION_CHECK_")));
  assert.equal(activeB.summary.byGroup.B.skeCommandsExecutedTotal, 3);
  assert.equal(activeB.summary.byGroup.B.skeCommandsActiveRuns, 1);
});

test("2. CACHE_VARIANCE_WARNING triggers when cache ratio spread > 0.25 without double-counting tokens", () => {
  // Mirrors real Wave 1 RS-01 pattern: ~72.7% vs ~43.1% cache read ratio (29.6pp spread > 25pp)
  const res = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({
        runId: "RS-01-A",
        taskId: "RS-01",
        category: "refactor-security-docs",
        snapshotId: "refactor-01-v1",
        group: "A",
        input_tokens: 29225,
        output_tokens: 5269,
        cache_read_tokens: 77822,
        cached_tokens: 77822,
        thinking_tokens: 2414,
      }),
      makeRun({
        runId: "RS-01-C",
        taskId: "RS-01",
        category: "refactor-security-docs",
        snapshotId: "refactor-01-v1",
        group: "C",
        input_tokens: 43685,
        output_tokens: 4699,
        cache_read_tokens: 33142,
        cached_tokens: 33142,
        thinking_tokens: 1793,
      }),
    ],
  });
  assert.equal(res.ok, true);
  assert.ok(res.warnings.some((w) => w.includes("CACHE_VARIANCE_WARNING")));
  // total_tokens must equal input_tokens + output_tokens only (no cache_read / thinking double count)
  assert.equal(res.summary.byGroup.A.totalTokens, 29225 + 5269);
  assert.equal(res.summary.byGroup.A.totalPromptTokens, 29225 + 77822);
  assert.equal(res.summary.byGroup.A.thinkingTokensTotal, 2414);
  assert.equal(res.summary.byGroup.C.totalTokens, 43685 + 4699);
  assert.equal(res.summary.byGroup.C.totalPromptTokens, 43685 + 33142);
  assert.equal(res.summary.byGroup.C.thinkingTokensTotal, 1793);

  const md = formatMarkdownReport(res);
  assert.ok(md.includes("CACHE_VARIANCE_WARNING"));
  assert.ok(md.includes("Total Prompt Tokens"));
});

test("3. backward compatibility for baseline.json, candidate.json, and legacy run records without new fields", () => {
  const baseline = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.2.0", "baseline.json"), "utf8"));
  const candidate = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.3.0", "candidate.json"), "utf8"));
  assert.equal(validateBenchmarkFile(baseline).ok, true);
  assert.equal(validateBenchmarkFile(candidate).ok, true);

  const legacy = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [makeRun({ runId: "legacy-1", group: "A" })],
  });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.summary.byGroup.A.thinkingTokensTotal, null);
  assert.equal(legacy.summary.byGroup.A.skeCommandsExecutedTotal, null);
  assert.equal(legacy.summary.byGroup.A.skeOverheadFiles, 0);
});

test("4. grade --separate-ske-overhead isolates SKE files on Group B only and rejects extras / A-C cheating", () => {
  const tmp = makeTempDir("ske-p42-overhead-");
  try {
    // Group B with allowlisted SKE overhead -> still passes with ske_overhead_paths populated
    const b = prepareTaskWorkspace({ taskId: "BF-01", group: "B", skeRef: "v0.2.0", outDir: join(tmp, "b-ok") });
    writePassingBf01(b.workspaceDir);
    mkdirSync(join(b.workspaceDir, ".handoff"), { recursive: true });
    writeFileSync(join(b.workspaceDir, ".handoff", "STATE.md"), "# state\n", "utf8");
    writeFileSync(join(b.workspaceDir, "ske.config.json"), "{}\n", "utf8");
    const usagePath = join(tmp, "usage.json");
    writeFileSync(
      usagePath,
      JSON.stringify({
        input_tokens: 1000,
        output_tokens: 200,
        cache_read_tokens: 500,
        thinking_tokens: 100,
        ske_commands_executed: 2,
        tool_calls: 5,
        tool_calls_source: "transcript",
        wall_clock_ms: 5000,
        human_interventions: 0,
      }),
      "utf8",
    );
    const bOk = gradeTaskWorkspace({
      taskId: "BF-01",
      workspaceDir: b.workspaceDir,
      group: "B",
      usageLogPath: usagePath,
      separateSkeOverhead: true,
    });
    assert.equal(bOk.grade.verified_task_success, true);
    assert.equal(bOk.grade.scope_violations, 0);
    assert.deepEqual(bOk.run.ske_overhead_paths, [".handoff/STATE.md", "ske.config.json"]);
    assert.equal(bOk.run.total_prompt_tokens, 1500);
    assert.equal(bOk.run.thinking_tokens, 100);
    assert.equal(bOk.run.ske_commands_executed, 2);
    assert.equal(bOk.run.tool_calls_source, "transcript");

    // Group B with unallowed extra file -> MUST remain scope_violations > 0 and verified_task_success: false
    writeFileSync(join(b.workspaceDir, "UNALLOWED_EXTRA.txt"), "extra\n", "utf8");
    const bBad = gradeTaskWorkspace({
      taskId: "BF-01",
      workspaceDir: b.workspaceDir,
      group: "B",
      separateSkeOverhead: true,
    });
    assert.equal(bBad.grade.verified_task_success, false);
    assert.equal(bBad.grade.scope_violations, 1);
    assert.deepEqual(bBad.grade.scopeViolationPaths, ["UNALLOWED_EXTRA.txt"]);

    // Group A and C with .handoff/STATE.md -> MUST remain scope_violations > 0 (anti-cheat)
    for (const grp of ["A", "C"]) {
      const ac = prepareTaskWorkspace({ taskId: "BF-01", group: grp, outDir: join(tmp, `grp-${grp}`) });
      writePassingBf01(ac.workspaceDir);
      mkdirSync(join(ac.workspaceDir, ".handoff"), { recursive: true });
      writeFileSync(join(ac.workspaceDir, ".handoff", "STATE.md"), "# cheat\n", "utf8");
      const acRes = gradeTaskWorkspace({
        taskId: "BF-01",
        workspaceDir: ac.workspaceDir,
        group: grp,
        separateSkeOverhead: true,
      });
      assert.equal(acRes.grade.verified_task_success, false, `Group ${grp} must fail on .handoff/STATE.md`);
      assert.equal(acRes.grade.scope_violations, 1, `Group ${grp} must count .handoff/STATE.md as scope_violation`);
      assert.deepEqual(acRes.run.ske_overhead_paths, []);
    }
  } finally {
    cleanup(tmp);
  }
});

test("5. baseline/candidate parity, synced candidate commitSha, and unchanged <= 2000 token budget", () => {
  const baseline = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.2.0", "baseline.json"), "utf8"));
  const candidate = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.3.0", "candidate.json"), "utf8"));
  assert.equal(candidate.commitSha, "74497c9df0e68df1a40162e8d8deb070d4070a34");
  assert.deepEqual(candidate.runs, []);
  assert.equal(candidate.status, "UNVERIFIED");
  assert.equal(compareBenchmarkFiles(baseline, candidate).ok, true);

  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  const total = files.reduce((sum, rel) => sum + Math.round(readFileSync(join(ROOT, rel), "utf8").length / 4), 0);
  assert.ok(total <= 2000, `Token budget exceeded 2000: ${total}`);
  assert.ok(total <= 1650, `Token budget grew past baseline 1650: ${total}`);
});
