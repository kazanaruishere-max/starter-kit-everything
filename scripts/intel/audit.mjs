// Deterministic Hygiene & Blind-Spot Audit (Node >=18, ESM, zero runtime dependencies).
// Detects:
//   1. Orphan / dead-code candidates (explicitly labeled "candidate", never absolute verdict)
//   2. Hardcoded production traps (local machine paths, loopback hosts, technical debt comment markers)
//   3. Native linter / dead-code tool recommendations from repo manifests

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, posix, resolve } from "node:path";
import { getAdapterForFile } from "./adapters/index.mjs";
import { isTestFile, isTextFile, toPosix } from "./files.mjs";
import { buildReverseGraph, loadTsPathConfigs } from "./impact.mjs";
import { getRoboticsNativeTools, isRoboticsDomain, ROBOTICS_DOMAIN_PROFILE } from "./robotics.mjs";
import { SCANNER_EXTRACTOR } from "./scanner.mjs";
import { readSnapshot, scanProject } from "./store.mjs";

const MAX_AUDIT_FILE_BYTES = 512 * 1024; // 512 KB

const FIXTURE_DIR_PREFIXES = [
  "benchmarks/fixtures/",
  "benchmarks/wave2-fixtures/",
  "__fixtures__/",
];

const EXCLUDED_DIR_PREFIXES = [
  "docs/",
  ".handoff/",
  ".agents/",
  ".opencode/",
  ".claude/",
  ".github/",
  "examples/",
  "hooks/",
  "bin/",
];

const BUILD_DIRS = new Set([
  ".next",
  "dist",
  "build",
  "target",
  "coverage",
  "out",
  ".turbo",
  ".nuxt",
  ".svelte-kit",
]);

const NEXT_APP_CONVENTION_RE = /(?:^|\/)app\/(?:.+\/)?(?:page|layout|loading|error|global-error|not-found|template|default|route)\.(?:ts|tsx|js|jsx|mjs|cjs)$/i;
const NEXT_PAGES_RE = /(?:^|\/)pages\/.+\.(?:ts|tsx|js|jsx)$/i;
const NEXT_HOOK_FILE_RE = /(?:^|\/)(?:src\/)?(?:middleware|instrumentation)\.(?:ts|js|mjs|cjs)$/i;
const NEST_ENTRY_RE = /\.(?:controller|module)\.ts$/i;
const RUST_ENTRY_RE = /(?:^|\/)(?:(?:src\/)?(?:lib|main)|build|(?:benches|examples|tests)\/[^/]+)\.rs$/i;
const RUST_PYO3_ATTR_RE = /#\[\s*py(?:module|function|class|methods)\b/;
const PY_SPECIAL_FILE_RE = /(?:^|\/)(?:__init__|__main__|conftest|manage)\.py$/i;
const PY_MAIN_GUARD_RE = /^\s*if\s+__name__\s*==\s*["']__main__["']\s*:/m;
const GO_PACKAGE_RE = /^\s*package\s+([A-Za-z_][A-Za-z0-9_]*)\b/m;

export const VALID_AUDIT_SEVERITIES = Object.freeze(["high", "medium", "info"]);
const SEVERITY_RANK = Object.freeze({ high: 3, medium: 2, info: 1 });

const EXCLUDED_CONFIG_FILES = new Set([
  "ske.config.json",
  "opencode.json",
  "mcp.example.json",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "go.sum",
]);

const ENTRY_STEMS = new Set(["index", "main"]);
const CODE_EXTS = new Set([
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx",
  ".py", ".go", ".rs", ".java", ".kt", ".rb", ".php", ".cs",
  ".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx",
]);

const DOC_EXTS = new Set([".md", ".txt", ".rst", ".adoc"]);

// Constructed dynamically so this file does not trigger its own literal trap patterns.
const LOCAL_PATH_WIN_RE = new RegExp(`\\b[A-Za-z]:(?:\\\\+|/)U` + `sers(?:\\\\+|/)[^\\\\/'"\\s]+`);
const LOCAL_PATH_MAC_RE = new RegExp(`(?<![A-Za-z0-9_])/U` + `sers/[A-Za-z0-9._-]+/`);
const LOCAL_PATH_LINUX_RE = new RegExp(`(?<![A-Za-z0-9_])/h` + `ome/[A-Za-z0-9._-]+/`);
const LOOPBACK_RE = new RegExp(`\\b(?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)(?::\\d+)?\\b`);
const MARKER_RE = new RegExp(`\\b(FIX` + `ME|HA` + `CK|XX` + `X)\\b`);

const ENV_FALLBACK_RE = /\b(?:process\.env\.|import\.meta\.env\.|os\.environ|os\.getenv|ENV\[)/;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*|#|--)/;
const LOOPBACK_GUARD_HELPER_RE = /\b(?:isInternalHost|isLocalHost|isLoopback|isLocalHostname|isAllowedHost|isPrivateHost|allowedHosts?|INTERNAL_HOSTS?|LOCAL_HOSTS?)\b/i;
const LOOPBACK_NEGATED_INCLUDES_RE = new RegExp(`!\\s*[A-Za-z0-9_.?]+\\.includes\\(\\s*["'](?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)["']\\s*\\)`);
const LOOPBACK_INCLUDES_CHECK_RE = new RegExp(`\\.includes\\(\\s*["'](?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)["']\\s*\\)`);
const LOOPBACK_PREFIX_CHECK_RE = new RegExp(`\\.startsWith\\(\\s*["'](?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)["']\\s*\\)`);
const LOOPBACK_COMPARISON_RE = new RegExp(`(?:[!=]==?\\s*["'](?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)["']|["'](?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)["']\\s*[!=]==?)`);
const LOOPBACK_SUFFIX_CHECK_RE = new RegExp(`\\.endsWith\\(\\s*["']\\.?local` + `host["']\\s*\\)`);
const LOOPBACK_CLI_HELP_RE = new RegExp(`\\bflag\\.(?:String|StringVar|Bool|BoolVar|Int|IntVar|Float64|Float64Var)\\s*\\([^,]+,\\s*[^,]+,\\s*[^,]+,\\s*["'][^"']*\\b(?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)\\b[^"']*["']\\s*\\)`);
const LOOPBACK_ACTIVE_URL_RE = new RegExp(`https?:\\/\\/(?:local` + `host|127\\.0\\.0\\.1|0\\.0\\.0\\.0)(?::\\d+)?\\b`, "i");

function isBuildArtifactPath(rel) {
  return rel.split("/").some((part) => BUILD_DIRS.has(part));
}

function isFrameworkEntryPoint(rel) {
  return (
    NEXT_APP_CONVENTION_RE.test(rel) ||
    NEXT_PAGES_RE.test(rel) ||
    NEXT_HOOK_FILE_RE.test(rel) ||
    NEST_ENTRY_RE.test(rel) ||
    RUST_ENTRY_RE.test(rel) ||
    PY_SPECIAL_FILE_RE.test(rel)
  );
}

function readAuditText(root, rel) {
  const fullPath = join(root, rel);
  if (!existsSync(fullPath)) return null;
  try {
    const stat = statSync(fullPath);
    if (!stat.isFile() || stat.size > MAX_AUDIT_FILE_BYTES) return null;
    const buf = readFileSync(fullPath);
    if (!isTextFile(rel, buf)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

function buildConnectedGoSamePackageFiles(root, knownFiles, reverseDeps) {
  const byDir = new Map();
  for (const rel of knownFiles) {
    if (!rel.endsWith(".go")) continue;
    const dir = posix.dirname(rel);
    let list = byDir.get(dir);
    if (!list) {
      list = [];
      byDir.set(dir, list);
    }
    list.push(rel);
  }

  const connected = new Set();
  for (const [, files] of byDir) {
    if (files.length < 2) continue;
    const pkgByFile = new Map();
    const pkgMembers = new Map();
    const pkgTestPresent = new Set();
    const pkgAnchorPresent = new Set();

    for (const rel of files) {
      const text = readAuditText(root, rel);
      const match = text ? text.match(GO_PACKAGE_RE) : null;
      if (!match) continue;
      const pkgName = match[1];
      const basePkg = pkgName.endsWith("_test") ? pkgName.slice(0, -5) : pkgName;
      pkgByFile.set(rel, pkgName);

      if (!pkgName.endsWith("_test")) {
        let members = pkgMembers.get(pkgName);
        if (!members) {
          members = [];
          pkgMembers.set(pkgName, members);
        }
        members.push(rel);
      }

      if (rel.endsWith("_test.go")) {
        pkgTestPresent.add(basePkg);
      }
      if (pkgName === "main" || posix.basename(rel).toLowerCase() === "main.go") {
        pkgAnchorPresent.add(pkgName);
      }
      const incoming = reverseDeps.get(rel);
      if (incoming && incoming.size > 0) {
        pkgAnchorPresent.add(pkgName);
      }
    }

    for (const [pkgName, members] of pkgMembers) {
      if (members.length < 2) continue;
      if (pkgAnchorPresent.has(pkgName) || pkgTestPresent.has(pkgName)) {
        for (const rel of members) connected.add(rel);
      }
    }
  }
  return connected;
}

export function isDefensiveLoopbackGuard(line) {
  if (LOOPBACK_ACTIVE_URL_RE.test(line)) return false;
  return (
    LOOPBACK_GUARD_HELPER_RE.test(line) ||
    LOOPBACK_NEGATED_INCLUDES_RE.test(line) ||
    LOOPBACK_INCLUDES_CHECK_RE.test(line) ||
    LOOPBACK_PREFIX_CHECK_RE.test(line) ||
    LOOPBACK_COMPARISON_RE.test(line) ||
    LOOPBACK_SUFFIX_CHECK_RE.test(line) ||
    LOOPBACK_CLI_HELP_RE.test(line)
  );
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeRel(filePath) {
  return toPosix(String(filePath)).replace(/^\.\//, "").replace(/^\/+/, "");
}

function isFixturePath(rel) {
  return (
    FIXTURE_DIR_PREFIXES.some((prefix) => rel.startsWith(prefix)) ||
    rel.includes("/__fixtures__/")
  );
}

function isDocOrMetaPath(rel) {
  if (isBuildArtifactPath(rel)) return true;
  if (isFixturePath(rel)) return true;
  const ext = extname(rel).toLowerCase();
  if (DOC_EXTS.has(ext)) return true;
  if (EXCLUDED_CONFIG_FILES.has(basename(rel))) return true;
  if (basename(rel).startsWith(".")) return true;
  if (/\.config\.[a-z0-9]+$/i.test(basename(rel))) return true;
  return EXCLUDED_DIR_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

function isOrphanExcluded(rel, declaredEntries) {
  if (isTestFile(rel)) return true;
  if (isDocOrMetaPath(rel)) return true;
  if (declaredEntries.has(rel)) return true;
  if (rel === "scripts/ske.mjs") return true;
  if (isFrameworkEntryPoint(rel)) return true;
  const stem = posix.basename(rel, posix.extname(rel)).toLowerCase();
  if (ENTRY_STEMS.has(stem)) return true;
  if (getAdapterForFile(rel).name === "generic") return true;
  return false;
}

function isTrapScanTarget(rel) {
  if (isTestFile(rel)) return false;
  if (isDocOrMetaPath(rel)) return false;
  const ext = extname(rel).toLowerCase();
  if (!CODE_EXTS.has(ext)) return false;
  return true;
}

function collectDeclaredEntryPoints(facts) {
  const entries = new Set();
  for (const fact of facts) {
    if (fact.type !== "entry_point") continue;
    // Trust manifest-declared entry points (main/bin) directly; filename heuristics are checked via ENTRY_STEMS.
    if (fact.value?.declaredBy === "filename-heuristic") continue;
    if (typeof fact.value?.path === "string" && fact.value.path.trim()) {
      entries.add(normalizeRel(fact.value.path.trim()));
    }
  }
  return entries;
}

function findOrphanCandidates(root, knownFiles, facts) {
  const tsConfigs = loadTsPathConfigs(root);
  const { reverseDeps } = buildReverseGraph(facts, knownFiles, { tsConfigs });
  const declaredEntries = collectDeclaredEntryPoints(facts);
  const connectedGoFiles = buildConnectedGoSamePackageFiles(root, knownFiles, reverseDeps);
  const candidates = [];
  let excludedFixtures = 0;

  for (const rel of [...knownFiles].sort(compareStrings)) {
    if (isFixturePath(rel)) {
      excludedFixtures += 1;
      continue;
    }
    if (isOrphanExcluded(rel, declaredEntries)) continue;
    const incoming = reverseDeps.get(rel);
    if (incoming && incoming.size > 0) continue;

    if (rel.endsWith(".go") && connectedGoFiles.has(rel)) continue;

    if (rel.endsWith(".rs")) {
      const text = readAuditText(root, rel);
      if (text && RUST_PYO3_ATTR_RE.test(text)) continue;
    }

    if (rel.endsWith(".py")) {
      const text = readAuditText(root, rel);
      if (text && PY_MAIN_GUARD_RE.test(text)) continue;
    }

    candidates.push({
      kind: "orphan_candidate",
      status: "candidate",
      label: "orphan candidate",
      severity: "info",
      file: rel,
      incomingDependents: 0,
      note: "0 incoming static imports detected; verify dynamic imports or CLI usage before removing.",
    });
  }

  return { candidates, excludedFixtures };
}

function scanFileForTraps(root, rel) {
  const fullPath = join(root, rel);
  if (!existsSync(fullPath)) return [];
  let stat;
  try {
    stat = statSync(fullPath);
  } catch {
    return [];
  }
  if (!stat.isFile() || stat.size > MAX_AUDIT_FILE_BYTES) return [];

  const buf = readFileSync(fullPath);
  if (!isTextFile(rel, buf)) return [];

  const text = buf.toString("utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const findings = [];

  const isPython = rel.endsWith(".py");
  let inPyDocstring = false;
  let pyDocDelim = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    const isComment = COMMENT_LINE_RE.test(line);
    let isPyDocLine = false;

    if (isPython && !isComment) {
      if (inPyDocstring) {
        isPyDocLine = true;
        if (line.includes(pyDocDelim)) {
          inPyDocstring = false;
          pyDocDelim = "";
        }
      } else {
        const trimmed = line.trimStart();
        const delim = trimmed.startsWith('"""') ? '"""' : trimmed.startsWith("'''") ? "'''" : "";
        if (delim) {
          isPyDocLine = true;
          const rest = trimmed.slice(3);
          if (!rest.includes(delim)) {
            inPyDocstring = true;
            pyDocDelim = delim;
          }
        }
      }
    }

    if (!isComment && !isPyDocLine) {
      const localMatch =
        line.match(LOCAL_PATH_WIN_RE) ??
        line.match(LOCAL_PATH_MAC_RE) ??
        line.match(LOCAL_PATH_LINUX_RE);
      if (localMatch) {
        findings.push({
          kind: "hardcoded_local_path",
          severity: "high",
          file: rel,
          line: lineNumber,
          match: localMatch[0],
          message: `Hardcoded local machine path found in production source: ${localMatch[0]}`,
        });
      }

      const loopbackMatch = line.match(LOOPBACK_RE);
      if (loopbackMatch && !ENV_FALLBACK_RE.test(line) && !isDefensiveLoopbackGuard(line)) {
        findings.push({
          kind: "hardcoded_loopback",
          severity: "medium",
          file: rel,
          line: lineNumber,
          match: loopbackMatch[0],
          message: `Hardcoded loopback host found without env fallback: ${loopbackMatch[0]}`,
        });
      }
    }

    const markerMatch = line.match(MARKER_RE);
    if (markerMatch) {
      findings.push({
        kind: "todo_marker",
        severity: "info",
        file: rel,
        line: lineNumber,
        match: markerMatch[1],
        message: `Technical debt marker (${markerMatch[1]}) found.`,
      });
    }
  }

  return findings;
}

function detectNativeTools(root, knownFiles = new Set(), { domainProfile = null } = {}) {
  const recommendations = [];
  const seen = new Set();
  const add = (tool, source, command, reason) => {
    const key = `${tool}:${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    recommendations.push({ tool, source, command, reason });
  };

  const pkgPath = join(root, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      const scripts = pkg.scripts ?? {};
      const has = (name) => name in allDeps || Object.values(scripts).some((s) => String(s).includes(name));

      if (has("knip")) add("knip", "package.json", "npx knip", "Unused files, exports, and dependencies analysis");
      if (has("eslint")) add("eslint", "package.json", "npx eslint .", "Static linting and code hygiene rules");
      if (has("@biomejs/biome") || has("biome")) add("biome", "package.json", "npx biome check .", "Fast linting and formatting check");
      if (has("typescript")) add("typescript", "package.json", "npx tsc --noEmit", "Static type checking");
    } catch {
      // Ignore malformed manifest during recommendation scan.
    }
  }

  const pyPath = join(root, "pyproject.toml");
  if (existsSync(pyPath)) {
    const text = readFileSync(pyPath, "utf8");
    if (/\bruff\b/.test(text)) add("ruff", "pyproject.toml", "uv run ruff check .", "Python linting and dead-import detection");
    if (/\bpyright\b/.test(text)) add("pyright", "pyproject.toml", "uv run pyright", "Python static type checking");
    if (/\bmypy\b/.test(text)) add("mypy", "pyproject.toml", "uv run mypy .", "Python static type checking");
    if (/\bvulture\b/.test(text)) add("vulture", "pyproject.toml", "uv run vulture", "Python unused code detection");
  }

  const cargoPath = join(root, "Cargo.toml");
  if (existsSync(cargoPath)) {
    add("cargo clippy", "Cargo.toml", "cargo clippy -- -D warnings", "Rust static linting and dead-code warnings");
    add("cargo test", "Cargo.toml", "cargo test", "Rust test suite verification");
  }

  const fileList = [...knownFiles];
  const robotics = isRoboticsDomain(root, { files: fileList, domainProfile });
  if (robotics.active) {
    const hasPython = fileList.some((rel) => extname(rel).toLowerCase() === ".py");
    for (const tool of getRoboticsNativeTools({ hasPython })) {
      add(tool.tool, tool.source, tool.command, tool.reason);
    }
  }

  return {
    tools: recommendations.sort((a, b) => compareStrings(a.tool, b.tool)),
    robotics,
  };
}

export function auditProject(root, { domainProfile = null } = {}) {
  const absRoot = resolve(root);
  let snapshot = readSnapshot(absRoot);
  let scanned = false;
  let staleSnapshotDetected = false;
  const warnings = [];
  if (snapshot) {
    const snapExtractor = snapshot.index?.extractor ?? snapshot.project?.extractor ?? null;
    if (!snapExtractor || snapExtractor !== SCANNER_EXTRACTOR) {
      staleSnapshotDetected = true;
      warnings.push(
        snapExtractor
          ? `Stale .ske/ snapshot detected (extractor=${snapExtractor}, expected=${SCANNER_EXTRACTOR}); re-scanned in memory without writing to disk.`
          : `Stale .ske/ snapshot detected (missing extractor metadata, expected=${SCANNER_EXTRACTOR}); re-scanned in memory without writing to disk.`,
      );
      snapshot = null;
    }
  }
  if (!snapshot) {
    const scanResult = scanProject(absRoot, { persist: false });
    snapshot = scanResult.snapshot;
    scanned = true;
  }

  const facts = snapshot?.facts ?? [];
  const knownFiles = new Set(Object.keys(snapshot?.index?.files ?? {}).map(normalizeRel));

  const { candidates: orphanCandidates, excludedFixtures } = findOrphanCandidates(absRoot, knownFiles, facts);

  const trapFindings = [];
  for (const rel of [...knownFiles].sort(compareStrings)) {
    if (!isTrapScanTarget(rel)) continue;
    trapFindings.push(...scanFileForTraps(absRoot, rel));
  }

  const { tools: recommendedTools, robotics } = detectNativeTools(absRoot, knownFiles, { domainProfile });

  const bySeverity = { high: 0, medium: 0, info: 0 };
  for (const f of trapFindings) {
    if (f.severity in bySeverity) bySeverity[f.severity] += 1;
  }
  bySeverity.info += orphanCandidates.length;

  const hasHighSeverity = bySeverity.high > 0;
  const roboticsMeta = robotics.active
    ? {
        domainProfile: ROBOTICS_DOMAIN_PROFILE,
        robotics: {
          active: true,
          reason: robotics.reason,
          indicators: robotics.indicators,
        },
      }
    : {};

  return {
    ok: true,
    root: absRoot,
    scanned,
    ...(staleSnapshotDetected ? { staleSnapshotDetected: true } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    hasHighSeverity,
    summary: {
      filesIndexed: knownFiles.size,
      orphanCandidates: orphanCandidates.length,
      ...(excludedFixtures > 0 ? { excludedFixtures } : {}),
      trapFindings: trapFindings.length,
      high: bySeverity.high,
      medium: bySeverity.medium,
      info: bySeverity.info,
      recommendedTools: recommendedTools.length,
    },
    orphanCandidates,
    findings: trapFindings,
    recommendedTools,
    ...roboticsMeta,
  };
}

export function filterAuditResultBySeverity(result, minSeverity) {
  if (!minSeverity || !(minSeverity in SEVERITY_RANK)) return result;
  const threshold = SEVERITY_RANK[minSeverity];
  const filteredFindings = (result.findings ?? []).filter((f) => (SEVERITY_RANK[f.severity] ?? 0) >= threshold);
  const filteredOrphans = threshold <= SEVERITY_RANK.info ? (result.orphanCandidates ?? []) : [];
  const bySeverity = { high: 0, medium: 0, info: 0 };
  for (const f of filteredFindings) {
    if (f.severity in bySeverity) bySeverity[f.severity] += 1;
  }
  bySeverity.info += filteredOrphans.length;

  return {
    ...result,
    minSeverity,
    hasHighSeverity: bySeverity.high > 0,
    summary: {
      ...result.summary,
      orphanCandidates: filteredOrphans.length,
      trapFindings: filteredFindings.length,
      high: bySeverity.high,
      medium: bySeverity.medium,
      info: bySeverity.info,
    },
    orphanCandidates: filteredOrphans,
    findings: filteredFindings,
  };
}

export function summarizeAuditResult(result, { sampleLimit = 10, orphanSampleLimit = 5 } = {}) {
  const byKind = {};
  for (const f of result.findings ?? []) {
    byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
  }
  if ((result.orphanCandidates?.length ?? 0) > 0) {
    byKind.orphan_candidate = result.orphanCandidates.length;
  }
  const sampleFindings = (result.findings ?? []).slice(0, sampleLimit);
  const sampleOrphans = (result.orphanCandidates ?? []).slice(0, orphanSampleLimit);

  return {
    ok: result.ok,
    root: result.root,
    scanned: result.scanned,
    ...(result.staleSnapshotDetected ? { staleSnapshotDetected: true } : {}),
    ...(result.warnings?.length ? { warnings: result.warnings } : {}),
    mode: "summary",
    ...(result.minSeverity ? { minSeverity: result.minSeverity } : {}),
    hasHighSeverity: result.hasHighSeverity,
    summary: {
      ...result.summary,
      byKind,
    },
    sampleFindings,
    sampleOrphans,
    truncated: {
      findings: Math.max(0, (result.findings?.length ?? 0) - sampleFindings.length),
      orphanCandidates: Math.max(0, (result.orphanCandidates?.length ?? 0) - sampleOrphans.length),
    },
    recommendedTools: result.recommendedTools ?? [],
    ...(result.domainProfile ? { domainProfile: result.domainProfile, robotics: result.robotics } : {}),
  };
}

export function formatAuditSummaryReport(summaryResult) {
  const s = summaryResult.summary;
  const lines = [];
  const sevTag = summaryResult.minSeverity ? ` minSeverity=${summaryResult.minSeverity}` : "";
  const fixtureTag = s.excludedFixtures > 0 ? ` excludedFixtures=${s.excludedFixtures}` : "";
  lines.push(`audit (summary): files=${s.filesIndexed} orphans=${s.orphanCandidates} (candidate)${fixtureTag} traps=${s.trapFindings} (high=${s.high}, medium=${s.medium}, info=${s.info})${sevTag}${summaryResult.scanned ? " (auto-scanned)" : ""}`);
  for (const w of summaryResult.warnings ?? []) {
    lines.push(`WARNING: ${w}`);
  }

  const kindEntries = Object.entries(s.byKind ?? {}).sort(([a], [b]) => compareStrings(a, b));
  if (kindEntries.length > 0) {
    lines.push(`categories: ${kindEntries.map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }

  if (summaryResult.sampleFindings.length > 0) {
    lines.push("");
    lines.push(`Sample trap findings (showing ${summaryResult.sampleFindings.length} of ${s.trapFindings}):`);
    for (const f of summaryResult.sampleFindings) {
      lines.push(`  - [${f.severity.toUpperCase()}] ${f.file}:${f.line} (${f.kind}) ${f.message}`);
    }
    if (summaryResult.truncated.findings > 0) {
      lines.push(`  ... (${summaryResult.truncated.findings} more finding(s) omitted; run without --summary for full list)`);
    }
  }

  if (summaryResult.sampleOrphans.length > 0) {
    lines.push("");
    lines.push(`Sample orphan candidates (showing ${summaryResult.sampleOrphans.length} of ${s.orphanCandidates}):`);
    for (const c of summaryResult.sampleOrphans) {
      lines.push(`  - [candidate] ${c.file}`);
    }
    if (summaryResult.truncated.orphanCandidates > 0) {
      lines.push(`  ... (${summaryResult.truncated.orphanCandidates} more orphan candidate(s) omitted; run without --summary for full list)`);
    }
  }

  if ((summaryResult.recommendedTools?.length ?? 0) > 0) {
    lines.push("");
    lines.push(`Recommended native tools: ${summaryResult.recommendedTools.map((t) => t.tool).join(", ")}`);
  }

  return lines.join("\n");
}

export function formatAuditReport(result) {
  const lines = [];
  lines.push(`audit: files=${result.summary.filesIndexed} orphans=${result.summary.orphanCandidates} (candidate) traps=${result.summary.trapFindings} (high=${result.summary.high}, medium=${result.summary.medium}, info=${result.summary.info})${result.scanned ? " (auto-scanned)" : ""}`);
  for (const w of result.warnings ?? []) {
    lines.push(`WARNING: ${w}`);
  }

  lines.push("");
  lines.push("Orphan candidates (not absolute dead-code verdict):");
  if (result.orphanCandidates.length === 0) {
    lines.push("  (none)");
  } else {
    for (const c of result.orphanCandidates) {
      lines.push(`  - [candidate] ${c.file} (0 incoming static imports)`);
    }
  }

  lines.push("");
  lines.push("Production trap findings:");
  if (result.findings.length === 0) {
    lines.push("  (none)");
  } else {
    for (const f of result.findings) {
      lines.push(`  - [${f.severity.toUpperCase()}] ${f.file}:${f.line} (${f.kind}) ${f.message}`);
    }
  }

  lines.push("");
  lines.push("Recommended native tools:");
  if (result.recommendedTools.length === 0) {
    lines.push("  (none detected in manifests)");
  } else {
    for (const t of result.recommendedTools) {
      lines.push(`  - ${t.tool} (${t.source}): ${t.command} — ${t.reason}`);
    }
  }

  return lines.join("\n");
}
