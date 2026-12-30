// Zero-dependency A/B/C benchmark validator & aggregator (pure Node.js ESM).
// Separate from scripts/intel/benchmark.mjs (which benchmarks project-facts.jsonl vs ske context).
// Run: node scripts/benchmark-report.mjs <file.json> [--markdown]

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VALID_GROUPS = new Set(["A", "B", "C"]);
const VALID_STATUSES = new Set(["PENDING", "VERIFIED", "FAILED"]);
const VALID_CATEGORIES = new Set([
  "greenfield-mvp",
  "brownfield-feature-bugfix",
  "refactor-security-docs",
  "greenfield-hard",
  "brownfield-security-docs",
  "brownfield-scope-integration",
  "ske-capability-probe",
]);
const B_ONLY_CATEGORIES = new Set(["ske-capability-probe"]);
const HEX_SHA_RE = /^[0-9a-f]{7,40}$/;

const VALID_TOOL_CALLS_SOURCES = new Set(["cli", "transcript", "unknown"]);
const CACHE_VARIANCE_THRESHOLD = 0.25;
const CACHE_VARIANCE_MODERATE_THRESHOLD = 0.15;

const NON_NEG_INT_FIELDS = [
  "input_tokens",
  "output_tokens",
  "cached_tokens",
  "cache_read_tokens",
  "thinking_tokens",
  "total_prompt_tokens",
  "ske_commands_executed",
  "ske_substantive_commands_executed",
  "ske_info_only_commands",
  "wall_clock_ms",
  "tool_calls",
  "human_interventions",
  "regressions",
  "scope_violations",
];

const CONTROLLED_FIELDS = [
  "harness",
  "harnessVersion",
  "model",
  "modelVersion",
  "snapshotId",
  "baseCommit",
];

function isNonNegInt(v) {
  return Number.isInteger(v) && v >= 0;
}

function stats(values) {
  if (values.length === 0) {
    return { count: 0, min: null, median: null, mean: null, max: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
  return {
    count: sorted.length,
    min: sorted[0],
    median,
    mean: Number((sum / sorted.length).toFixed(2)),
    max: sorted[sorted.length - 1],
  };
}

export function validateRun(run, idx = 0) {
  const errors = [];
  const label = run && typeof run.runId === "string" ? run.runId : `runs[${idx}]`;
  if (!run || typeof run !== "object" || Array.isArray(run)) {
    return [`${label}: must be an object`];
  }
  if (run.schemaVersion !== 1) errors.push(`${label}: schemaVersion must be 1`);
  for (const field of ["runId", "taskId", "harness", "harnessVersion", "model", "modelVersion", "snapshotId", "baseCommit"]) {
    if (typeof run[field] !== "string" || run[field].trim().length === 0) {
      errors.push(`${label}: ${field} must be a non-empty string`);
    }
  }
  if (typeof run.baseCommit === "string" && !HEX_SHA_RE.test(run.baseCommit)) {
    errors.push(`${label}: baseCommit must be a lowercase hex SHA (7-40 chars)`);
  }
  if (!VALID_CATEGORIES.has(run.category)) {
    errors.push(`${label}: category must be one of ${[...VALID_CATEGORIES].join(", ")}`);
  }
  if (!VALID_GROUPS.has(run.group)) {
    errors.push(`${label}: group must be A, B, or C`);
  }
  if (!VALID_STATUSES.has(run.status)) {
    errors.push(`${label}: status must be PENDING, VERIFIED, or FAILED`);
  }
  if (run.verified_task_success !== null && typeof run.verified_task_success !== "boolean") {
    errors.push(`${label}: verified_task_success must be boolean or null`);
  }
  if (run.quality_score !== null && (typeof run.quality_score !== "number" || Number.isNaN(run.quality_score) || run.quality_score < 0 || run.quality_score > 100)) {
    errors.push(`${label}: quality_score must be a number in [0, 100] or null`);
  }
  if (run.recovery_rate !== null && (typeof run.recovery_rate !== "number" || Number.isNaN(run.recovery_rate) || run.recovery_rate < 0 || run.recovery_rate > 1)) {
    errors.push(`${label}: recovery_rate must be a number in [0, 1] or null`);
  }
  for (const field of NON_NEG_INT_FIELDS) {
    const v = run[field];
    if (v !== null && v !== undefined && !isNonNegInt(v)) {
      errors.push(`${label}: ${field} must be a non-negative integer or null`);
    }
  }
  if (run.tool_calls_source !== undefined && run.tool_calls_source !== null && !VALID_TOOL_CALLS_SOURCES.has(run.tool_calls_source)) {
    errors.push(`${label}: tool_calls_source must be cli, transcript, unknown, or null`);
  }
  for (const arrField of ["ske_overhead_paths", "ske_commands_list", "environment_confounders"]) {
    const val = run[arrField];
    if (val !== undefined && (!Array.isArray(val) || val.some((x) => typeof x !== "string"))) {
      errors.push(`${label}: ${arrField} must be an array of strings`);
    }
  }
  return errors;
}

export function checkControlledVariables(runs) {
  const errors = [];
  const byTask = new Map();
  for (const run of runs) {
    if (!run || typeof run.taskId !== "string") continue;
    const list = byTask.get(run.taskId) ?? [];
    list.push(run);
    byTask.set(run.taskId, list);
  }
  for (const [taskId, groupRuns] of byTask) {
    if (groupRuns.length < 2) continue;
    const ref = groupRuns[0];
    for (let i = 1; i < groupRuns.length; i += 1) {
      const other = groupRuns[i];
      for (const field of CONTROLLED_FIELDS) {
        if (ref[field] !== other[field]) {
          errors.push(
            `Mismatched ${field} for taskId=${taskId} (${ref.runId}:${ref.group}=${ref[field]} vs ${other.runId}:${other.group}=${other[field]})`,
          );
        }
      }
    }
  }
  return errors;
}

function summarizeGroup(runs) {
  const evaluated = runs.filter((r) => r.status !== "PENDING");
  const pendingTasks = runs.length - evaluated.length;
  const passedVerifiedTasks = evaluated.filter((r) => r.verified_task_success === true).length;
  const totalTasks = evaluated.length;
  const verifiedSuccessRate = totalTasks === 0
    ? null
    : Number(((passedVerifiedTasks / totalTasks) * 100).toFixed(2));

  const runTokens = [];
  let totalTokensSum = 0;
  let hasAnyToken = false;
  let totalPromptSum = 0;
  let hasAnyPrompt = false;
  let cachedTokensTotal = 0;
  let hasAnyCached = false;
  const thinkingTokensValues = [];
  let thinkingTokensSum = 0;
  let skeCommandsSum = 0;
  let hasAnySkeCommands = false;
  let skeCommandsActiveRuns = 0;
  let skeOverheadFiles = 0;
  const wallClockMs = [];
  const qualityScores = [];
  let regressions = 0;
  let scopeViolations = 0;

  for (const r of evaluated) {
    if (isNonNegInt(r.input_tokens) && isNonNegInt(r.output_tokens)) {
      const t = r.input_tokens + r.output_tokens;
      runTokens.push(t);
      totalTokensSum += t;
      hasAnyToken = true;
    }
    const cacheRead = isNonNegInt(r.cache_read_tokens)
      ? r.cache_read_tokens
      : (isNonNegInt(r.cached_tokens) ? r.cached_tokens : null);
    if (cacheRead !== null) {
      cachedTokensTotal += cacheRead;
      hasAnyCached = true;
    }
    const promptToks = isNonNegInt(r.total_prompt_tokens)
      ? r.total_prompt_tokens
      : (isNonNegInt(r.input_tokens) ? r.input_tokens + (cacheRead ?? 0) : null);
    if (promptToks !== null) {
      totalPromptSum += promptToks;
      hasAnyPrompt = true;
    }
    if (isNonNegInt(r.thinking_tokens)) {
      thinkingTokensValues.push(r.thinking_tokens);
      thinkingTokensSum += r.thinking_tokens;
    }
    if (isNonNegInt(r.ske_commands_executed)) {
      skeCommandsSum += r.ske_commands_executed;
      hasAnySkeCommands = true;
      if (r.ske_commands_executed >= 1) skeCommandsActiveRuns += 1;
    }
    if (Array.isArray(r.ske_overhead_paths)) {
      skeOverheadFiles += r.ske_overhead_paths.length;
    }
    if (isNonNegInt(r.wall_clock_ms)) wallClockMs.push(r.wall_clock_ms);
    if (typeof r.quality_score === "number") qualityScores.push(r.quality_score);
    if (isNonNegInt(r.regressions)) regressions += r.regressions;
    if (isNonNegInt(r.scope_violations)) scopeViolations += r.scope_violations;
  }

  const totalTokens = hasAnyToken ? totalTokensSum : null;
  const tokenPerVerifiedSuccess = (passedVerifiedTasks === 0 || totalTokens === null)
    ? null
    : Number((totalTokens / passedVerifiedTasks).toFixed(2));
  const thinkingStats = stats(thinkingTokensValues);

  return {
    totalTasks,
    pendingTasks,
    passedVerifiedTasks,
    verifiedSuccessRate,
    totalTokens,
    totalPromptTokens: hasAnyPrompt ? totalPromptSum : null,
    cachedTokensTotal: hasAnyCached ? cachedTokensTotal : null,
    thinkingTokensTotal: thinkingTokensValues.length > 0 ? thinkingTokensSum : null,
    thinkingTokensMedian: thinkingStats.median,
    skeCommandsExecutedTotal: hasAnySkeCommands ? skeCommandsSum : null,
    skeCommandsActiveRuns: hasAnySkeCommands ? skeCommandsActiveRuns : null,
    skeOverheadFiles,
    tokenPerVerifiedSuccess,
    tokensPerRun: stats(runTokens),
    wallClockMs: stats(wallClockMs),
    meanQualityScore: qualityScores.length === 0
      ? null
      : Number((qualityScores.reduce((a, b) => a + b, 0) / qualityScores.length).toFixed(2)),
    regressions,
    scopeViolations,
  };
}

export function aggregateRuns(runs) {
  const byGroup = {};
  for (const g of ["A", "B", "C"]) {
    const groupRuns = runs.filter((r) => r.group === g);
    if (groupRuns.length > 0) byGroup[g] = summarizeGroup(groupRuns);
  }
  const byCategory = {};
  for (const cat of VALID_CATEGORIES) {
    const catRuns = runs.filter((r) => r.category === cat);
    if (catRuns.length === 0) continue;
    byCategory[cat] = {};
    for (const g of ["A", "B", "C"]) {
      const gr = catRuns.filter((r) => r.group === g);
      if (gr.length > 0) byCategory[cat][g] = summarizeGroup(gr);
    }
  }
  return { byGroup, byCategory };
}

export function validateBenchmarkFile(data) {
  const errors = [];
  if (!data || typeof data !== "object") {
    return { ok: false, errors: ["Benchmark file must be a JSON object or array"], runs: [], summary: null };
  }
  const runs = Array.isArray(data) ? data : data.runs;
  if (!Array.isArray(runs)) {
    return { ok: false, errors: ["Missing 'runs' array"], runs: [], summary: null };
  }
  if (!Array.isArray(data) && data.schemaVersion !== 1) {
    errors.push("Top-level schemaVersion must be 1");
  }
  runs.forEach((r, i) => errors.push(...validateRun(r, i)));
  errors.push(...checkControlledVariables(runs));
  const hasBOnlyRun = runs.some(
    (r) => r && (B_ONLY_CATEGORIES.has(r.category) || r.comparisonScope === "B-only"),
  );
  const hasAbcRun = runs.some(
    (r) => r && !B_ONLY_CATEGORIES.has(r.category) && r.comparisonScope !== "B-only",
  );
  if (hasBOnlyRun && (hasAbcRun || (!Array.isArray(data) && data.comparisonScope === "A-B-C"))) {
    errors.push(
      "Mixed comparisonScope: B-only / ske-capability-probe runs must not be aggregated with A-B-C runs",
    );
  }
  const summary = aggregateRuns(runs);
  const warnings = collectHonestyWarnings(summary, runs);
  return { ok: errors.length === 0, errors, warnings, runs, summary };
}

function getCacheMetrics(r) {
  const cacheRead = isNonNegInt(r?.cache_read_tokens)
    ? r.cache_read_tokens
    : (isNonNegInt(r?.cached_tokens) ? r.cached_tokens : null);
  if (cacheRead === null || !isNonNegInt(r?.input_tokens)) return null;
  const totalPrompt = isNonNegInt(r?.total_prompt_tokens)
    ? r.total_prompt_tokens
    : r.input_tokens + cacheRead;
  if (totalPrompt <= 0) return null;
  return { cacheRead, inputTokens: r.input_tokens, totalPrompt, ratio: cacheRead / totalPrompt };
}

function collectCacheVarianceWarnings(runs) {
  const warnings = [];
  const byTask = new Map();
  for (const r of runs) {
    if (!r || r.status === "PENDING" || typeof r.taskId !== "string") continue;
    const m = getCacheMetrics(r);
    if (!m) continue;
    const list = byTask.get(r.taskId) ?? [];
    list.push({ runId: r.runId ?? r.group, group: r.group, ...m });
    byTask.set(r.taskId, list);
  }
  for (const [taskId, items] of byTask) {
    if (items.length < 2) continue;
    let minItem = items[0];
    let maxItem = items[0];
    for (const it of items) {
      if (it.ratio < minItem.ratio) minItem = it;
      if (it.ratio > maxItem.ratio) maxItem = it;
    }
    const diff = maxItem.ratio - minItem.ratio;
    const detail =
      `taskId=${taskId} cache ratio spread ${(diff * 100).toFixed(1)}pp ` +
      `(${maxItem.runId}: ${(maxItem.ratio * 100).toFixed(1)}%, input+cache=${maxItem.inputTokens}+${maxItem.cacheRead}=${maxItem.totalPrompt} vs ` +
      `${minItem.runId}: ${(minItem.ratio * 100).toFixed(1)}%, input+cache=${minItem.inputTokens}+${minItem.cacheRead}=${minItem.totalPrompt}).`;
    if (diff > CACHE_VARIANCE_THRESHOLD) {
      warnings.push(
        `CACHE_VARIANCE_WARNING: ${detail} Do not interpret uncached input_tokens jump as efficiency regression without checking total_prompt_tokens.`,
      );
    } else if (diff > CACHE_VARIANCE_MODERATE_THRESHOLD) {
      warnings.push(
        `CACHE_VARIANCE_MODERATE: ${detail} Moderate cache variance (15pp-25pp); inspect input+cache total_prompt_tokens alongside uncached input_tokens.`,
      );
    }
  }
  return warnings;
}

function collectManipulationWarnings(runs) {
  const warnings = [];
  const groupB = runs.filter((r) => r && r.group === "B" && r.status !== "PENDING");
  if (groupB.length === 0) return warnings;

  const hasSubstantive = (r) =>
    r.ske_substantive_commands_executed !== null && r.ske_substantive_commands_executed !== undefined;

  const infoOnlyRuns = groupB.filter(
    (r) =>
      hasSubstantive(r) &&
      r.ske_substantive_commands_executed === 0 &&
      ((r.ske_commands_executed ?? 0) > 0 || (r.ske_info_only_commands ?? 0) > 0),
  );
  const zeroRuns = groupB.filter((r) =>
    hasSubstantive(r)
      ? r.ske_substantive_commands_executed === 0
      : r.ske_commands_executed === 0,
  );
  const nullRuns = groupB.filter(
    (r) =>
      !hasSubstantive(r) &&
      (r.ske_commands_executed === null || r.ske_commands_executed === undefined),
  );

  if (zeroRuns.length > 0) {
    const infoSuffix = infoOnlyRuns.length > 0
      ? ` (MANIPULATION_CHECK_INFO_ONLY: ${infoOnlyRuns.map((r) => r.runId).join(", ")} invoked only --help/--version/info commands)`
      : "";
    warnings.push(
      `MANIPULATION_CHECK_FAILED: ${zeroRuns.length}/${groupB.length} Group B run(s) executed 0 substantive SKE commands ` +
      `(${zeroRuns.map((r) => r.runId).join(", ")})${infoSuffix}. Comparison A vs B does not validly measure SKE effect.`,
    );
  }
  if (nullRuns.length > 0) {
    warnings.push(
      `MANIPULATION_CHECK_UNVERIFIED: ${nullRuns.length}/${groupB.length} Group B run(s) missing ske_commands_executed ` +
      `(${nullRuns.map((r) => r.runId).join(", ")}).`,
    );
  }
  return warnings;
}

function collectHonestyWarnings(summary, runs = []) {
  const warnings = [];
  const a = summary?.byGroup?.A;
  for (const g of ["B", "C"]) {
    const other = summary?.byGroup?.[g];
    if (!a || !other) continue;
    if (
      a.verifiedSuccessRate !== null &&
      other.verifiedSuccessRate !== null &&
      a.totalTokens !== null &&
      other.totalTokens !== null &&
      other.totalTokens < a.totalTokens &&
      other.verifiedSuccessRate < a.verifiedSuccessRate
    ) {
      warnings.push(
        `Group ${g} uses fewer tokens than Group A (${other.totalTokens} < ${a.totalTokens}) but Verified Success Rate dropped (${other.verifiedSuccessRate}% < ${a.verifiedSuccessRate}%). Do not claim efficiency gain.`,
      );
    }
  }
  warnings.push(...collectManipulationWarnings(runs));
  warnings.push(...collectCacheVarianceWarnings(runs));
  return warnings;
}

export function compareBenchmarkFiles(baselineData, candidateData) {
  const baseRes = validateBenchmarkFile(baselineData);
  const candRes = validateBenchmarkFile(candidateData);
  const errors = [...baseRes.errors.map((e) => `[baseline] ${e}`), ...candRes.errors.map((e) => `[candidate] ${e}`)];
  const warnings = [...new Set([
    ...baseRes.warnings,
    ...candRes.warnings,
    ...collectCacheVarianceWarnings([...baseRes.runs, ...candRes.runs]),
  ])];

  const extractSnapshots = (data) => {
    const map = new Map();
    for (const cat of data?.categories ?? []) {
      for (const t of cat?.taskTemplates ?? []) {
        map.set(t.taskId, { snapshotId: t.snapshotId, snapshotSha256: t.snapshotSha256 ?? null });
      }
    }
    return map;
  };

  const baseSnaps = extractSnapshots(baselineData);
  const candSnaps = extractSnapshots(candidateData);
  if (baseSnaps.size !== candSnaps.size) {
    errors.push(`Snapshot count mismatch: baseline=${baseSnaps.size} vs candidate=${candSnaps.size}`);
  } else {
    for (const [taskId, b] of baseSnaps) {
      const c = candSnaps.get(taskId);
      if (!c) {
        errors.push(`Missing taskId=${taskId} in candidate`);
      } else if (b.snapshotId !== c.snapshotId || b.snapshotSha256 !== c.snapshotSha256) {
        errors.push(`Snapshot mismatch for taskId=${taskId}: baseline=${b.snapshotId}/${b.snapshotSha256} vs candidate=${c.snapshotId}/${c.snapshotSha256}`);
      }
    }
  }

  const baseB = baseRes.summary?.byGroup?.B;
  const candB = candRes.summary?.byGroup?.B;
  if (
    baseB && candB &&
    baseB.verifiedSuccessRate !== null && candB.verifiedSuccessRate !== null &&
    baseB.totalTokens !== null && candB.totalTokens !== null &&
    candB.totalTokens < baseB.totalTokens &&
    candB.verifiedSuccessRate < baseB.verifiedSuccessRate
  ) {
    warnings.push(
      `Candidate Group B uses fewer tokens (${candB.totalTokens} < ${baseB.totalTokens}) but Verified Success Rate dropped (${candB.verifiedSuccessRate}% < ${baseB.verifiedSuccessRate}%). Do not claim efficiency gain.`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    baseline: {
      version: baselineData?.baselineVersion ?? baselineData?.version ?? "UNSPECIFIED_VERSION",
      commitSha: baselineData?.commitSha ?? "unknown",
      status: baselineData?.status ?? "UNVERIFIED",
      summary: baseRes.summary,
    },
    candidate: {
      version: candidateData?.baselineVersion ?? candidateData?.version ?? "UNSPECIFIED_VERSION",
      commitSha: candidateData?.commitSha ?? "unknown",
      status: candidateData?.status ?? "UNVERIFIED",
      summary: candRes.summary,
    },
  };
}

function fmt(v, suffix = "") {
  return v === null || v === undefined ? "N/A" : `${v}${suffix}`;
}

export function formatMarkdownReport(result) {
  const lines = [
    "| Group | Evaluated | Pending | Verified Success Rate | Total Tokens | Tokens / Verified Success | Median Wall Clock (ms) | Mean Quality | Regressions | Scope Violations | Total Prompt Tokens | Thinking Tokens (total/med) | SKE Cmds (total/runs) | SKE Overhead Files |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const entries = Object.entries(result.summary?.byGroup ?? {});
  if (entries.length === 0) {
    lines.push("| (none) | 0 | 0 | N/A | N/A | N/A | N/A | N/A | 0 | 0 | N/A | N/A | N/A | 0 |");
  } else {
    for (const [g, s] of entries) {
      const thinkingLabel = s.thinkingTokensTotal === null
        ? "N/A"
        : `${s.thinkingTokensTotal}/${fmt(s.thinkingTokensMedian)}`;
      const skeCmdLabel = g !== "B" || s.skeCommandsExecutedTotal === null
        ? "N/A"
        : `${s.skeCommandsExecutedTotal}/${s.skeCommandsActiveRuns}`;
      lines.push(
        `| ${g} | ${s.totalTasks} | ${s.pendingTasks} | ${fmt(s.verifiedSuccessRate, "%")} | ${fmt(s.totalTokens)} | ${fmt(s.tokenPerVerifiedSuccess)} | ${fmt(s.wallClockMs.median)} | ${fmt(s.meanQualityScore)} | ${s.regressions} | ${s.scopeViolations} | ${fmt(s.totalPromptTokens)} | ${thinkingLabel} | ${skeCmdLabel} | ${s.skeOverheadFiles ?? 0} |`,
      );
    }
  }
  if (result.warnings && result.warnings.length > 0) {
    lines.push("", "**Honesty Warnings:**", ...result.warnings.map((w) => `- ${w}`));
  }
  if (result.errors.length > 0) {
    lines.push("", "**Validation Errors:**", ...result.errors.map((e) => `- ${e}`));
  }
  return lines.join("\n");
}

function main() {
  const argv = process.argv.slice(2);
  const wantMarkdown = argv.includes("--markdown");
  const fileArgs = argv.filter((a) => !a.startsWith("-"));
  if (fileArgs.length === 0) {
    console.error("Usage: node scripts/benchmark-report.mjs <file.json> [candidate.json] [--markdown]");
    process.exit(2);
  }
  if (fileArgs.length >= 2) {
    let baseData;
    let candData;
    try {
      baseData = JSON.parse(readFileSync(resolve(fileArgs[0]), "utf8"));
      candData = JSON.parse(readFileSync(resolve(fileArgs[1]), "utf8"));
    } catch (err) {
      console.error(`Failed to parse JSON: ${err.message}`);
      process.exit(1);
    }
    const cmp = compareBenchmarkFiles(baseData, candData);
    if (wantMarkdown) {
      const lines = [
        `Comparison: **${cmp.baseline.version}** (\`${cmp.baseline.commitSha.slice(0, 8)}\`) vs **${cmp.candidate.version}** (\`${cmp.candidate.commitSha.slice(0, 8)}\`)`,
        `- Status: baseline=\`${cmp.baseline.status}\`, candidate=\`${cmp.candidate.status}\``,
        "",
        "### Baseline",
        formatMarkdownReport({ errors: [], warnings: [], summary: cmp.baseline.summary }),
        "",
        "### Candidate",
        formatMarkdownReport({ errors: [], warnings: [], summary: cmp.candidate.summary }),
      ];
      if (cmp.warnings.length > 0) lines.push("", "**Honesty Warnings:**", ...cmp.warnings.map((w) => `- ${w}`));
      if (cmp.errors.length > 0) lines.push("", "**Validation Errors:**", ...cmp.errors.map((e) => `- ${e}`));
      console.log(lines.join("\n"));
    } else {
      console.log(JSON.stringify(cmp, null, 2));
    }
    process.exit(cmp.ok ? 0 : 1);
  }
  const absPath = resolve(fileArgs[0]);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(absPath, "utf8"));
  } catch (err) {
    console.error(`Failed to parse JSON (${absPath}): ${err.message}`);
    process.exit(1);
  }
  const result = validateBenchmarkFile(parsed);
  if (wantMarkdown) {
    console.log(formatMarkdownReport(result));
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
  process.exit(result.ok ? 0 : 1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
