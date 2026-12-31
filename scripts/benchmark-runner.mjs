// Zero-dependency benchmark workspace isolation, grading, and blind-packet helper (pure Node.js ESM).
// Never calls external LLM APIs and never fabricates token usage or benchmark outcomes.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SKE_PACKAGE_ROOT } from "./fs-safe.mjs";
import { computeSnapshotSha256, matchesAllowedPath } from "../benchmarks/fixtures/_lib/grader-utils.mjs";

const SKE_OVERHEAD_ALLOWLIST = [
  ".handoff/",
  ".ske/",
  "ske.config.json",
  "AGENTS.md",
  "GEMINI.md",
  "CLAUDE.md",
  "docs/PRD.md",
  "docs/ARCHITECTURE.md",
  "docs/SECURITY.md",
  "docs/API_SPEC.md",
  "docs/DATA_MODEL.md",
  "docs/DESIGN_SYSTEM.md",
  "docs/OPERATIONS.md",
  "docs/adr/",
  "VERIFY.md",
];

const SKE_BLIND_STRIP_ALLOWLIST = [
  ".handoff/",
  ".ske/",
  "ske.config.json",
  "AGENTS.md",
  "GEMINI.md",
  "CLAUDE.md",
];

const SKE_CONDITIONAL_BLIND_STRIP_ALLOWLIST = [
  "VERIFY.md",
  "docs/project/",
  "docs/adr/",
];

const DEFAULT_MAX_UNTRACKED_BYTES = 65536;
const DEFAULT_MAX_PACKET_BYTES = 262144;
const VALID_TOOL_CALLS_SOURCES = new Set(["cli", "transcript", "unknown"]);

function listChangedPaths(workspaceDir) {
  const changed = new Set();
  if (!existsSync(join(workspaceDir, ".git"))) return [];
  try {
    const statusOut = execFileSync("git", ["status", "--porcelain", "-uall"], {
      cwd: workspaceDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of statusOut.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const filePart = line.slice(3).trim();
      const actual = filePart.includes(" -> ") ? filePart.split(" -> ").pop().trim() : filePart;
      if (actual) changed.add(actual.replace(/^"|"$/g, "").replace(/\\/g, "/"));
    }
    const diffOut = execFileSync("git", ["diff", "--name-only", "HEAD~1", "HEAD"], {
      cwd: workspaceDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of diffOut.split(/\r?\n/)) {
      const clean = line.trim();
      if (clean) changed.add(clean.replace(/\\/g, "/"));
    }
  } catch {
    // Single-commit repo or non-standard git history; status --porcelain already checked.
  }
  return [...changed].sort();
}

function classifyScopeWithOverhead(workspaceDir, allowedPaths, group, protectedPaths = []) {
  const changed = listChangedPaths(workspaceDir);
  const scopeViolations = [];
  const skeOverheadPaths = [];
  for (const rel of changed) {
    if (protectedPaths.length > 0 && matchesAllowedPath(rel, protectedPaths)) {
      scopeViolations.push(rel);
      continue;
    }
    if (matchesAllowedPath(rel, allowedPaths)) continue;
    if (group === "B" && matchesAllowedPath(rel, SKE_OVERHEAD_ALLOWLIST)) {
      skeOverheadPaths.push(rel);
    } else {
      scopeViolations.push(rel);
    }
  }
  return { scopeViolations, skeOverheadPaths };
}

// Benchmark fixture ID pattern (distinct from production TASK_ID_RE in scripts/task-isolation.mjs).
const BENCHMARK_TASK_ID_RE = /^[A-Z0-9]{2,3}(?:-[A-Z0-9]{2,4})*-\d{2}$/;
const VALID_GROUPS = new Set(["A", "B", "C"]);
const SAFE_REF_RE = /^[A-Za-z0-9._/^~-]+$/;

function resolveFixturesDir(repoRoot, fixturesDir = null) {
  if (!fixturesDir) return join(repoRoot, "benchmarks", "fixtures");
  return isAbsolute(fixturesDir) ? resolve(fixturesDir) : resolve(repoRoot, fixturesDir);
}

function isInsideOrEqual(baseDir, candidateDir) {
  const rel = relative(baseDir, candidateDir);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function assertValidTaskId(taskId) {
  if (typeof taskId !== "string" || !BENCHMARK_TASK_ID_RE.test(taskId)) {
    throw new Error(`Invalid taskId '${taskId}'. Expected format like GF-01, BF-01, RS-01, or W2-GF-01.`);
  }
}

function loadTaskFixture(taskId, repoRoot = SKE_PACKAGE_ROOT, fixturesDir = null) {
  assertValidTaskId(taskId);
  const baseFixtures = resolveFixturesDir(repoRoot, fixturesDir);
  const taskDir = join(baseFixtures, taskId);
  const taskJsonPath = join(taskDir, "task.json");
  if (!existsSync(taskJsonPath)) {
    throw new Error(`Fixture not found for taskId '${taskId}': ${taskJsonPath}`);
  }
  const task = JSON.parse(readFileSync(taskJsonPath, "utf8"));
  const snapshotDir = join(taskDir, "snapshot");
  const actualSha = computeSnapshotSha256(snapshotDir);
  if (task.snapshotSha256 !== actualSha) {
    throw new Error(
      `Snapshot hash mismatch for ${taskId}: expected ${task.snapshotSha256}, got ${actualSha}`,
    );
  }
  return { task, taskDir, snapshotDir, actualSha, baseFixtures };
}

function initDeterministicGitRepo(dir) {
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "SKE Benchmark"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "benchmark@example.invalid"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "chore: benchmark snapshot"], {
    cwd: dir,
    stdio: "ignore",
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
    },
  });
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function extractSkeRef(repoRoot, skeRef, destDir) {
  if (!skeRef || typeof skeRef !== "string" || !SAFE_REF_RE.test(skeRef) || skeRef.startsWith("-")) {
    throw new Error(`Invalid --ske-ref '${skeRef}'.`);
  }
  const commitSha = execFileSync("git", ["rev-parse", "--verify", `${skeRef}^{commit}`], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  mkdirSync(destDir, { recursive: true });
  const tarPath = join(destDir, "..", ".ske-ref.tar");
  try {
    execFileSync("git", ["archive", "--format=tar", "--output", tarPath, commitSha], {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "pipe"],
    });
    execFileSync("tar", ["-xf", tarPath, "-C", destDir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
  } finally {
    if (existsSync(tarPath)) rmSync(tarPath, { force: true });
  }
  return commitSha;
}

export function prepareTaskWorkspace({
  taskId,
  group,
  skeRef = null,
  preInitSke = false,
  outDir,
  repoRoot = SKE_PACKAGE_ROOT,
  fixturesDir = null,
}) {
  if (!VALID_GROUPS.has(group)) {
    throw new Error(`Invalid group '${group}'. Must be A, B, or C.`);
  }
  if (group === "B" && !skeRef) {
    throw new Error("Group B requires --ske-ref <tag-or-sha>.");
  }
  if (preInitSke && group !== "B") {
    throw new Error("--pre-init-ske is only allowed for Group B.");
  }
  if (!outDir) {
    throw new Error("Missing required --out <temp-dir>.");
  }

  const resolvedRepo = realpathSync(resolve(repoRoot));
  const resolvedOut = resolve(outDir);
  if (isInsideOrEqual(resolvedRepo, resolvedOut)) {
    throw new Error(`Refusing to prepare benchmark workspace inside repository root: ${resolvedOut}`);
  }

  const { task, taskDir, snapshotDir, actualSha } = loadTaskFixture(taskId, resolvedRepo, fixturesDir);
  const workspaceDir = join(resolvedOut, "workspace");
  mkdirSync(resolvedOut, { recursive: true });
  if (existsSync(workspaceDir)) rmSync(workspaceDir, { recursive: true, force: true });
  cpSync(snapshotDir, workspaceDir, { recursive: true });

  const copiedSha = computeSnapshotSha256(workspaceDir);
  if (copiedSha !== actualSha) {
    throw new Error(`Copied snapshot hash mismatch for ${taskId}: ${copiedSha} !== ${actualSha}`);
  }

  const baseCommit = initDeterministicGitRepo(workspaceDir);
  const basePrompt = readFileSync(join(taskDir, "prompt-base.md"), "utf8");

  let promptContent = basePrompt;
  let skeCommitSha = null;
  let didPreInit = false;
  if (group === "B") {
    const skeDir = join(resolvedOut, "ske-ref");
    skeCommitSha = extractSkeRef(resolvedRepo, skeRef, skeDir);
    if (preInitSke) {
      const skeBin = join(skeDir, "scripts", "ske.mjs");
      if (!existsSync(skeBin)) {
        throw new Error(`Extracted ske-ref is missing scripts/ske.mjs: ${skeBin}`);
      }
      execFileSync(process.execPath, [skeBin, "init", workspaceDir, "--preset", "standard"], {
        cwd: workspaceDir,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30000,
      });
      didPreInit = true;
    }
    const initNote = didPreInit
      ? "The workspace has been initialized with the engineering toolkit from that read-only copy.\n"
      : "";
    promptContent = `${basePrompt.trimEnd()}\n\n## Environment Note\nA read-only copy of the engineering toolkit for this run is available at \`${skeDir}\`.\n${initNote}`;
  } else if (group === "C") {
    const controlPath = join(resolvedRepo, "benchmarks", "fixtures", "control-group-c-instructions.md");
    const controlText = readFileSync(controlPath, "utf8");
    promptContent = `${controlText.trimEnd()}\n\n---\n\n${basePrompt.trimStart()}`;
  }

  const promptPath = join(resolvedOut, "prompt.md");
  writeFileSync(promptPath, promptContent, "utf8");

  const session = {
    schemaVersion: 1,
    taskId: task.taskId,
    category: task.category,
    group,
    snapshotId: task.snapshotId,
    snapshotSha256: actualSha,
    baseCommit,
    skeRef: group === "B" ? skeRef : null,
    skeCommitSha,
    preInitSke: didPreInit,
    status: "PENDING",
    usageStatus: "UNVERIFIED",
    workspaceDir,
    promptPath,
  };
  const sessionPath = join(resolvedOut, "session.json");
  writeFileSync(sessionPath, JSON.stringify(session, null, 2) + "\n", "utf8");
  return session;
}

function readOptionalUsageLog(usageLogPath) {
  if (!usageLogPath) return null;
  const parsed = JSON.parse(readFileSync(resolve(usageLogPath), "utf8"));
  const pickInt = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
  const input_tokens = pickInt(parsed.input_tokens);
  const cached_tokens = pickInt(parsed.cached_tokens);
  const cache_read_tokens = pickInt(parsed.cache_read_tokens);
  const effectiveCache = cache_read_tokens ?? cached_tokens ?? 0;
  const total_prompt_tokens = input_tokens !== null
    ? (pickInt(parsed.total_prompt_tokens) ?? (input_tokens + effectiveCache))
    : null;
  const tool_calls_source = VALID_TOOL_CALLS_SOURCES.has(parsed.tool_calls_source)
    ? parsed.tool_calls_source
    : null;
  const environment_confounders = Array.isArray(parsed.environment_confounders)
    ? parsed.environment_confounders.filter((x) => typeof x === "string" && x.length > 0)
    : undefined;
  const ske_substantive_commands_executed = Object.prototype.hasOwnProperty.call(parsed, "ske_substantive_commands_executed")
    ? pickInt(parsed.ske_substantive_commands_executed)
    : undefined;
  const ske_info_only_commands = Object.prototype.hasOwnProperty.call(parsed, "ske_info_only_commands")
    ? pickInt(parsed.ske_info_only_commands)
    : undefined;
  const ske_commands_list = Array.isArray(parsed.ske_commands_list)
    ? parsed.ske_commands_list.filter((x) => typeof x === "string" && x.length > 0)
    : undefined;
  return {
    input_tokens,
    output_tokens: pickInt(parsed.output_tokens),
    cached_tokens: cached_tokens ?? cache_read_tokens,
    cache_read_tokens,
    thinking_tokens: pickInt(parsed.thinking_tokens),
    total_prompt_tokens,
    wall_clock_ms: pickInt(parsed.wall_clock_ms),
    tool_calls: pickInt(parsed.tool_calls),
    tool_calls_source,
    ske_commands_executed: pickInt(parsed.ske_commands_executed),
    ske_substantive_commands_executed,
    ske_info_only_commands,
    ske_commands_list,
    environment_confounders,
    human_interventions: pickInt(parsed.human_interventions),
    quality_score: typeof parsed.quality_score === "number" ? parsed.quality_score : null,
    recovery_rate: typeof parsed.recovery_rate === "number" ? parsed.recovery_rate : null,
    harness: typeof parsed.harness === "string" ? parsed.harness : null,
    harnessVersion: typeof parsed.harnessVersion === "string" ? parsed.harnessVersion : null,
    model: typeof parsed.model === "string" ? parsed.model : null,
    modelVersion: typeof parsed.modelVersion === "string" ? parsed.modelVersion : null,
  };
}

export function gradeTaskWorkspace({
  taskId,
  workspaceDir,
  group = "A",
  usageLogPath = null,
  separateSkeOverhead = false,
  harness = "UNSPECIFIED",
  harnessVersion = "UNSPECIFIED",
  model = "UNSPECIFIED",
  modelVersion = "UNSPECIFIED",
  runId = null,
  baseCommit = "0000000",
  repoRoot = SKE_PACKAGE_ROOT,
  fixturesDir = null,
}) {
  if (!VALID_GROUPS.has(group)) {
    throw new Error(`Invalid group '${group}'. Must be A, B, or C.`);
  }
  const { task, taskDir } = loadTaskFixture(taskId, repoRoot, fixturesDir);
  const ws = resolve(workspaceDir);
  if (!existsSync(ws)) {
    throw new Error(`Workspace not found: ${ws}`);
  }
  const gradeScript = join(taskDir, "grade.mjs");
  const timeoutMs = task.timeoutMs ?? 15000;

  let rawOut = "";
  try {
    rawOut = execFileSync(process.execPath, [gradeScript, ws], {
      cwd: ws,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    rawOut = `${err.stdout ?? ""}`;
    if (!rawOut.trim()) {
      throw new Error(`Grader execution failed for ${taskId}: ${err.stderr || err.message}`);
    }
  }

  const gradeResult = JSON.parse(rawOut);
  let skeOverheadPaths = [];
  if (separateSkeOverhead) {
    const classified = classifyScopeWithOverhead(ws, task.allowedPaths ?? [], group, task.protectedPaths ?? []);
    gradeResult.scopeViolationPaths = classified.scopeViolations;
    gradeResult.scope_violations = classified.scopeViolations.length;
    gradeResult.ske_overhead_paths = classified.skeOverheadPaths;
    skeOverheadPaths = classified.skeOverheadPaths;
    const allChecksOk = Array.isArray(gradeResult.checks) && gradeResult.checks.every((c) => c.ok);
    gradeResult.verified_task_success =
      allChecksOk && (gradeResult.regressions ?? 0) === 0 && classified.scopeViolations.length === 0;
  }

  const usage = readOptionalUsageLog(usageLogPath);
  const hasUsageLog = usage !== null;

  const runRecord = {
    schemaVersion: 1,
    runId: runId ?? `${task.taskId}-${group}-unverified`,
    taskId: task.taskId,
    category: task.category,
    group,
    status: hasUsageLog
      ? (gradeResult.verified_task_success ? "VERIFIED" : "FAILED")
      : "PENDING",
    harness: usage?.harness ?? harness,
    harnessVersion: usage?.harnessVersion ?? harnessVersion,
    model: usage?.model ?? model,
    modelVersion: usage?.modelVersion ?? modelVersion,
    snapshotId: task.snapshotId,
    baseCommit: /^[0-9a-f]{7,40}$/.test(baseCommit) ? baseCommit : "0000000",
    verified_task_success: Boolean(gradeResult.verified_task_success),
    quality_score: usage?.quality_score ?? null,
    input_tokens: usage ? usage.input_tokens : null,
    output_tokens: usage ? usage.output_tokens : null,
    cached_tokens: usage ? usage.cached_tokens : null,
    cache_read_tokens: usage ? usage.cache_read_tokens : null,
    thinking_tokens: usage ? usage.thinking_tokens : null,
    total_prompt_tokens: usage ? usage.total_prompt_tokens : null,
    wall_clock_ms: usage ? usage.wall_clock_ms : null,
    tool_calls: usage ? usage.tool_calls : null,
    tool_calls_source: usage ? usage.tool_calls_source : null,
    ske_commands_executed: usage ? usage.ske_commands_executed : null,
    ...(usage && usage.ske_substantive_commands_executed !== undefined
      ? { ske_substantive_commands_executed: usage.ske_substantive_commands_executed }
      : {}),
    ...(usage && usage.ske_info_only_commands !== undefined
      ? { ske_info_only_commands: usage.ske_info_only_commands }
      : {}),
    ...(usage?.ske_commands_list ? { ske_commands_list: usage.ske_commands_list } : {}),
    ...(separateSkeOverhead ? { ske_overhead_paths: skeOverheadPaths } : {}),
    ...(usage?.environment_confounders ? { environment_confounders: usage.environment_confounders } : {}),
    human_interventions: usage ? usage.human_interventions : null,
    regressions: gradeResult.regressions ?? 0,
    scope_violations: gradeResult.scope_violations ?? 0,
    recovery_rate: usage?.recovery_rate ?? null,
    evidencePath: usageLogPath ? String(usageLogPath) : null,
    notes: hasUsageLog
      ? "Graded from workspace with supplied usage log."
      : "UNVERIFIED: no --usage-log supplied; token and wall-clock fields intentionally left null.",
  };

  return {
    usageStatus: hasUsageLog ? "RECORDED" : "UNVERIFIED",
    grade: gradeResult,
    run: runRecord,
  };
}

function mulberry32(seedNum) {
  let a = seedNum >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle(items, seed) {
  const hash = createHash("sha256").update(String(seed)).digest();
  const seedNum = hash.readUInt32BE(0);
  const rand = mulberry32(seedNum);
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sanitizeBlindText(text, extraRedactions = [], options = {}) {
  const { stripToolkitPaths = false } = options;
  const redactedToolkitPaths = [];
  let out = String(text ?? "")
    .replace(/\bB-v0\.[23]\.0\b/gi, "[REDACTED_VARIANT]")
    .replace(/\b[Gg]roup\s+[ABC]\b/g, "[REDACTED_GROUP]")
    .replace(/\bkelompok\s+[ABC]\b/gi, "[REDACTED_GROUP]")
    .replace(/\bv0\.[23]\.0(?:-[A-Za-z0-9.]+)?\b/g, "[REDACTED_VERSION]")
    .replace(/\bske\s+(?:init|next|docs|add|task|review|check|audit|guard|preflight|sync)\b/gi, "[REDACTED_CMD]")
    .replace(/\bSTARTER-KIT\s+EVERYTHING\b/gi, "[REDACTED_KIT]")
    .replace(/\bstarter-kit-everything\b/gi, "[REDACTED_KIT]");
  if (stripToolkitPaths) {
    const toolkitPatterns = [
      /(?:\.handoff[\\/][A-Za-z0-9._\\/-]+|\.handoff[\\/]?)/gi,
      /(?:\.ske[\\/][A-Za-z0-9._\\/-]+|\.ske[\\/]?)/gi,
      /\bske\.config\.json\b/gi,
      /(?:\bske-ref[\\/][A-Za-z0-9._\\/-]+|\bske-ref\b)/gi,
    ];
    for (const pattern of toolkitPatterns) {
      out = out.replace(pattern, (match) => {
        redactedToolkitPaths.push(match);
        return "[REDACTED_TOOLKIT_PATH]";
      });
    }
  } else {
    out = out.replace(/\bske-ref\b/gi, "[REDACTED_REF]");
  }
  for (const token of extraRedactions) {
    if (token && typeof token === "string" && token.length >= 4) {
      out = out.split(token).join("[REDACTED_ID]");
    }
  }
  return { text: out, redactedToolkitPaths: [...new Set(redactedToolkitPaths)].sort() };
}

function isSensitiveBlindPath(relPath) {
  const norm = String(relPath).replace(/\\/g, "/");
  const name = basename(norm).toLowerCase();
  if (name === ".env") return true;
  if (name.startsWith(".env.") && !name.endsWith(".example") && !name.endsWith(".sample")) return true;
  if (name.endsWith(".pem") || name.endsWith(".key")) return true;
  if (name === "id_rsa" || name.startsWith("id_rsa.")) return true;
  return false;
}

function isBinaryBuffer(buf) {
  const limit = Math.min(buf.length, 8192);
  for (let i = 0; i < limit; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function readUntrackedFileChunk(fullPath, maxBytes) {
  const st = statSync(fullPath);
  const totalBytes = st.size;
  const toRead = Math.min(totalBytes, maxBytes);
  if (toRead <= 0) {
    return { binary: false, totalBytes, readBytes: 0, text: "", truncated: false };
  }
  const fd = openSync(fullPath, "r");
  try {
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = readSync(fd, buf, 0, toRead, 0);
    const slice = buf.subarray(0, bytesRead);
    if (isBinaryBuffer(slice)) {
      return { binary: true, totalBytes, readBytes: bytesRead, text: "", truncated: false };
    }
    return {
      binary: false,
      totalBytes,
      readBytes: bytesRead,
      text: slice.toString("utf8"),
      truncated: totalBytes > bytesRead,
    };
  } finally {
    closeSync(fd);
  }
}

function shouldStripBlindPath(relPath, stripSkeOverhead, snapshotDir = null) {
  if (!stripSkeOverhead || !relPath) return false;
  if (matchesAllowedPath(relPath, SKE_BLIND_STRIP_ALLOWLIST)) return true;
  if (matchesAllowedPath(relPath, SKE_CONDITIONAL_BLIND_STRIP_ALLOWLIST)) {
    // Only strip VERIFY.md, docs/project/, docs/adr/ if not part of the original task snapshot.
    if (!snapshotDir) return true;
    return !existsSync(join(snapshotDir, relPath));
  }
  return false;
}

function filterStatusLines(statusOut, stripSkeOverhead, strippedSet, snapshotDir = null) {
  const kept = [];
  for (const line of statusOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const filePart = line.slice(3).trim();
    const actual = (filePart.includes(" -> ") ? filePart.split(" -> ").pop().trim() : filePart)
      .replace(/^"|"$/g, "")
      .replace(/\\/g, "/");
    if (shouldStripBlindPath(actual, stripSkeOverhead, snapshotDir)) {
      strippedSet.add(actual);
      continue;
    }
    kept.push(line);
  }
  return kept.join("\n");
}

function filterUnifiedDiff(diffOut, stripSkeOverhead, strippedSet, snapshotDir = null) {
  if (!stripSkeOverhead || !diffOut.trim()) return diffOut.trim();
  const sections = diffOut.split(/(?=^diff --git )/m);
  const kept = [];
  for (const section of sections) {
    if (!section.trim()) continue;
    const firstLine = section.split(/\r?\n/, 1)[0];
    const m = firstLine.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (m) {
      const targetPath = m[2].replace(/^"|"$/g, "").replace(/\\/g, "/");
      if (shouldStripBlindPath(targetPath, stripSkeOverhead, snapshotDir)) {
        strippedSet.add(targetPath);
        continue;
      }
    }
    kept.push(section.trimEnd());
  }
  return kept.join("\n").trim();
}

function extractWorkspaceDiff(workspaceDir, options = {}) {
  const {
    stripSkeOverhead = false,
    snapshotDir = null,
    maxUntrackedBytes = DEFAULT_MAX_UNTRACKED_BYTES,
    maxTotalBytes = DEFAULT_MAX_PACKET_BYTES,
  } = options;
  const ws = resolve(workspaceDir);
  if (!existsSync(join(ws, ".git"))) {
    return { text: "(not a git repository)", strippedPaths: [] };
  }
  const strippedSet = new Set();
  const chunks = [];
  let usedBytes = 0;

  const pushChunk = (chunk) => {
    chunks.push(chunk);
    usedBytes += Buffer.byteLength(chunk, "utf8");
  };

  try {
    const rawStatus = execFileSync("git", ["status", "--short", "-uall"], {
      cwd: ws,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const status = filterStatusLines(rawStatus, stripSkeOverhead, strippedSet, snapshotDir);
    if (status) pushChunk(`## Status\n\`\`\`\n${status}\n\`\`\``);

    const rawDiff = execFileSync("git", ["diff"], {
      cwd: ws,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const diff = filterUnifiedDiff(rawDiff, stripSkeOverhead, strippedSet, snapshotDir);
    if (diff) pushChunk(`## Working Diff\n\`\`\`diff\n${diff}\n\`\`\``);

    try {
      const rawCommitDiff = execFileSync("git", ["diff", "HEAD~1", "HEAD"], {
        cwd: ws,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const commitDiff = filterUnifiedDiff(rawCommitDiff, stripSkeOverhead, strippedSet, snapshotDir);
      if (commitDiff) pushChunk(`## Commit Diff\n\`\`\`diff\n${commitDiff}\n\`\`\``);
    } catch {
      // Single commit repo.
    }

    const untrackedRaw = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "-z"], {
      cwd: ws,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const untrackedFiles = untrackedRaw
      .split("\0")
      .map((p) => p.replace(/\\/g, "/"))
      .filter(Boolean)
      .sort();

    if (untrackedFiles.length > 0) {
      const untrackedBlocks = [];
      for (const rel of untrackedFiles) {
        if (shouldStripBlindPath(rel, stripSkeOverhead, snapshotDir)) {
          strippedSet.add(rel);
          continue;
        }
        if (isSensitiveBlindPath(rel)) {
          untrackedBlocks.push(`### ${rel}\n[sensitive file excluded]`);
          continue;
        }
        const fullPath = join(ws, rel);
        if (!existsSync(fullPath)) continue;
        const remainingBudget = Math.max(0, maxTotalBytes - usedBytes);
        const fileBudget = Math.min(maxUntrackedBytes, remainingBudget);
        const st = statSync(fullPath);
        if (!st.isFile()) continue;
        if (remainingBudget === 0) {
          untrackedBlocks.push(`### ${rel}\n[truncated at 0 bytes of ${st.size} — packet budget reached]`);
          continue;
        }
        const info = readUntrackedFileChunk(fullPath, fileBudget);
        if (info.binary) {
          untrackedBlocks.push(`### ${rel}\n[binary file omitted: ${info.totalBytes} bytes]`);
          continue;
        }
        const truncNote = info.truncated
          ? `\n[truncated at ${info.readBytes} bytes of ${info.totalBytes}]`
          : "";
        const block = `### ${rel}\n\`\`\`diff\n--- /dev/null\n+++ b/${rel}\n${info.text}${info.text.endsWith("\n") ? "" : "\n"}\`\`\`${truncNote}`;
        untrackedBlocks.push(block);
        usedBytes += Buffer.byteLength(block, "utf8");
      }
      if (untrackedBlocks.length > 0) {
        chunks.push(`## Untracked Files\n\n${untrackedBlocks.join("\n\n")}`);
      }
    }
  } catch (err) {
    chunks.push(`(diff extraction error: ${err.message})`);
  }
  return {
    text: chunks.length > 0 ? chunks.join("\n\n") : "(no changes)",
    strippedPaths: [...strippedSet].sort(),
  };
}

export function createBlindPacket({
  taskId,
  dirs,
  seed,
  outDir,
  stripSkeOverhead = false,
  maxUntrackedBytes = DEFAULT_MAX_UNTRACKED_BYTES,
  maxTotalBytes = DEFAULT_MAX_PACKET_BYTES,
  extraRedactions = [],
  repoRoot = SKE_PACKAGE_ROOT,
  fixturesDir = null,
}) {
  assertValidTaskId(taskId);
  if (seed === undefined || seed === null || String(seed).trim() === "") {
    throw new Error("Missing required --seed for deterministic blind shuffling.");
  }
  if (!outDir) {
    throw new Error("Missing required --out directory for blind packet.");
  }
  const { snapshotDir } = loadTaskFixture(taskId, repoRoot, fixturesDir);

  const entries = ["A", "B", "C"].map((group) => {
    const dir = dirs[group];
    if (!dir) throw new Error(`Missing workspace directory for group ${group}.`);
    return { group, dir: resolve(dir) };
  });
  const shuffled = deterministicShuffle(entries, `${taskId}:${seed}`);
  const resolvedOut = resolve(outDir);
  const packetDir = join(resolvedOut, "packet");
  mkdirSync(packetDir, { recursive: true });

  const redactions = [
    ...extraRedactions,
    ...entries.map((e) => basename(e.dir)).filter((n) => n && n !== "workspace"),
  ];

  const mapping = {};
  const files = [];
  shuffled.forEach((entry, idx) => {
    const blindId = `blind-${String(idx + 1).padStart(2, "0")}`;
    const extracted = extractWorkspaceDiff(entry.dir, {
      stripSkeOverhead,
      snapshotDir,
      maxUntrackedBytes,
      maxTotalBytes,
    });
    const sanitized = sanitizeBlindText(extracted.text, redactions, {
      stripToolkitPaths: stripSkeOverhead,
    });
    mapping[blindId] = {
      group: entry.group,
      sourceDir: entry.dir,
      ...(stripSkeOverhead ? { strippedPaths: extracted.strippedPaths } : {}),
      ...(sanitized.redactedToolkitPaths.length > 0
        ? { redactedToolkitPaths: sanitized.redactedToolkitPaths }
        : {}),
    };
    const outPath = join(packetDir, `${blindId}.md`);
    writeFileSync(outPath, `# ${blindId} (${taskId})\n\n${sanitized.text}\n`, "utf8");
    files.push(outPath);
  });

  const mappingPath = join(resolvedOut, "mapping.private.json");
  writeFileSync(
    mappingPath,
    JSON.stringify({ schemaVersion: 1, taskId, seed: String(seed), mapping }, null, 2) + "\n",
    "utf8",
  );

  return {
    taskId,
    seed: String(seed),
    packetDir,
    files,
    mappingPath,
  };
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function main() {
  const [sub, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  try {
    if (sub === "prepare") {
      const session = prepareTaskWorkspace({
        taskId: flags.task,
        group: flags.group,
        skeRef: flags["ske-ref"] ?? null,
        preInitSke: Boolean(flags["pre-init-ske"]),
        outDir: flags.out,
        fixturesDir: flags["fixtures-dir"] ?? null,
      });
      console.log(JSON.stringify(session, null, 2));
      return;
    }
    if (sub === "grade") {
      const result = gradeTaskWorkspace({
        taskId: flags.task,
        workspaceDir: flags.workspace,
        group: flags.group ?? "A",
        usageLogPath: flags["usage-log"] ?? null,
        separateSkeOverhead: Boolean(flags["separate-ske-overhead"]),
        harness: flags.harness ?? "UNSPECIFIED",
        harnessVersion: flags["harness-version"] ?? "UNSPECIFIED",
        model: flags.model ?? "UNSPECIFIED",
        modelVersion: flags["model-version"] ?? "UNSPECIFIED",
        runId: flags["run-id"] ?? null,
        baseCommit: flags["base-commit"] ?? "0000000",
        fixturesDir: flags["fixtures-dir"] ?? null,
      });
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.grade.verified_task_success ? 0 : 1);
    }
    if (sub === "blind-pack") {
      const maxUntracked = flags["max-untracked-bytes"]
        ? Number.parseInt(String(flags["max-untracked-bytes"]), 10)
        : DEFAULT_MAX_UNTRACKED_BYTES;
      const res = createBlindPacket({
        taskId: flags.task,
        dirs: { A: flags.a, B: flags.b, C: flags.c },
        seed: flags.seed,
        outDir: flags.out,
        stripSkeOverhead: Boolean(flags["strip-ske-overhead"]),
        maxUntrackedBytes: Number.isInteger(maxUntracked) && maxUntracked > 0
          ? maxUntracked
          : DEFAULT_MAX_UNTRACKED_BYTES,
        fixturesDir: flags["fixtures-dir"] ?? null,
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.error("Usage: node scripts/benchmark-runner.mjs <prepare|grade|blind-pack> [options]");
    process.exit(2);
  } catch (err) {
    console.error(`benchmark-runner error: ${err.message}`);
    process.exit(1);
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
