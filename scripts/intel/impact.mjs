// Deterministic Change Impact Analysis (Node >=18, ESM, zero runtime dependencies).
// Uses verified `import` facts stored in .ske/memory/project-facts.jsonl (auto-scans if missing).

import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { spawnSync } from "node:child_process";
import { getChangedFiles } from "../governance.mjs";
import { isIgnoredPath, isTestFile, SKIP_DIRS, toPosix } from "./files.mjs";
import { readSnapshot, scanProject } from "./store.mjs";

const JS_TS_EXTS = [".mjs", ".js", ".cjs", ".ts", ".mts", ".cts", ".tsx", ".jsx", ".astro"];
const MAX_TSCONFIG_READ_BYTES = 256 * 1024;
const MAX_TSCONFIG_DEPTH = 3;
const PY_ABS_MOD_RE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const MANIFEST_NAMES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
  "requirements.txt",
  "Cargo.toml",
  "go.mod",
]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeRel(filePath) {
  return toPosix(String(filePath)).replace(/^\.\//, "").replace(/^\/+/, "");
}

function stripQueryAndHash(specifier) {
  return String(specifier).split(/[?#]/, 1)[0];
}

function stripJsonCommentsAndTrailingCommas(raw) {
  let out = "";
  let inString = false;
  let escape = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < raw.length && raw[i] !== "\n") i++;
      if (i < raw.length) out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i += 1;
      continue;
    }
    out += ch;
  }
  // Remove trailing commas outside strings before } or ].
  let cleaned = "";
  inString = false;
  escape = false;
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (inString) {
      cleaned += ch;
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] === "}" || out[j] === "]") continue;
    }
    cleaned += ch;
  }
  return cleaned;
}

function isWithinPosixDir(candidate, dir) {
  if (!candidate || candidate === ".." || candidate.startsWith("../") || posix.isAbsolute(candidate)) {
    return false;
  }
  if (!dir || dir === ".") return true;
  return candidate === dir || candidate.startsWith(`${dir}/`);
}

function parseTsConfigEntry(relDir, rawText) {
  let parsed;
  try {
    parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(rawText));
  } catch {
    return null;
  }
  const compilerOptions = parsed?.compilerOptions;
  if (!compilerOptions || typeof compilerOptions !== "object") return null;
  const rawPaths = compilerOptions.paths;
  if (!rawPaths || typeof rawPaths !== "object" || Array.isArray(rawPaths)) return null;

  const baseUrlRaw = typeof compilerOptions.baseUrl === "string" ? compilerOptions.baseUrl.trim() : ".";
  const baseUrlPosix = toPosix(baseUrlRaw || ".").replace(/^\.\//, "");
  const normalizedDir = relDir ? normalizeRel(relDir) : "";
  const joinedBase = normalizedDir ? posix.join(normalizedDir, baseUrlPosix) : baseUrlPosix;
  const baseDir = posix.normalize(joinedBase).replace(/^\.\//, "").replace(/\/$/, "");
  if (baseDir !== "." && baseDir !== "" && !isWithinPosixDir(baseDir, normalizedDir)) {
    return null;
  }

  const mappings = [];
  for (const [pattern, targets] of Object.entries(rawPaths)) {
    if (typeof pattern !== "string" || !Array.isArray(targets)) continue;
    const validTargets = targets.filter((t) => typeof t === "string" && t.trim().length > 0);
    if (validTargets.length === 0) continue;
    mappings.push({ pattern, targets: validTargets });
  }
  if (mappings.length === 0) return null;

  // Prefer more specific patterns first (longer non-wildcard length).
  mappings.sort((a, b) => b.pattern.replace("*", "").length - a.pattern.replace("*", "").length || compareStrings(a.pattern, b.pattern));

  return {
    dir: normalizedDir,
    baseDir: baseDir === "." ? "" : baseDir,
    mappings,
  };
}

export function loadTsPathConfigs(root, maxDepth = MAX_TSCONFIG_DEPTH) {
  if (!root || !existsSync(root)) return [];
  const configs = [];

  const visit = (dirAbs, relDir, depth) => {
    let entries;
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const fullPath = join(dirAbs, entry.name);
      let lst;
      try {
        lst = lstatSync(fullPath);
      } catch {
        continue;
      }
      if (lst.isSymbolicLink()) continue;
      if (lst.isFile() && entry.name === "tsconfig.json") {
        try {
          const st = statSync(fullPath);
          if (st.isFile() && st.size <= MAX_TSCONFIG_READ_BYTES) {
            const raw = readFileSync(fullPath, "utf8");
            const cfg = parseTsConfigEntry(relDir, raw);
            if (cfg) configs.push(cfg);
          }
        } catch {
          // Ignore unreadable tsconfig.json.
        }
      } else if (lst.isDirectory() && depth < maxDepth) {
        const nextRel = relDir ? `${relDir}/${entry.name}` : entry.name;
        visit(fullPath, nextRel, depth + 1);
      }
    }
  };

  visit(root, "", 0);
  // Longest dir prefix first so sub-project tsconfig.json wins over root tsconfig.json.
  configs.sort((a, b) => b.dir.length - a.dir.length || compareStrings(a.dir, b.dir));
  return configs;
}

function resolveJsTsCandidate(candidate, knownFiles) {
  if (knownFiles.has(candidate)) return candidate;
  for (const ext of JS_TS_EXTS) {
    if (knownFiles.has(`${candidate}${ext}`)) return `${candidate}${ext}`;
  }
  for (const ext of JS_TS_EXTS) {
    const idx = posix.join(candidate, `index${ext}`);
    if (knownFiles.has(idx)) return idx;
  }
  // TS ESM convention: .js -> .ts/.tsx, .mjs -> .mts
  if (candidate.endsWith(".js")) {
    const stem = candidate.slice(0, -3);
    for (const ext of [".ts", ".tsx"]) {
      if (knownFiles.has(`${stem}${ext}`)) return `${stem}${ext}`;
    }
  } else if (candidate.endsWith(".mjs")) {
    const stem = candidate.slice(0, -4);
    if (knownFiles.has(`${stem}.mts`)) return `${stem}.mts`;
  }
  return null;
}

function resolveTsPathAlias(fromFile, spec, knownFiles, tsConfigs) {
  if (!Array.isArray(tsConfigs) || tsConfigs.length === 0) return null;
  if (spec.startsWith("node:")) return null;

  for (const cfg of tsConfigs) {
    if (cfg.dir && fromFile !== cfg.dir && !fromFile.startsWith(`${cfg.dir}/`)) {
      continue;
    }
    for (const { pattern, targets } of cfg.mappings) {
      const starIdx = pattern.indexOf("*");
      let matched = null;
      if (starIdx === -1) {
        if (spec === pattern) matched = "";
      } else {
        const prefix = pattern.slice(0, starIdx);
        const suffix = pattern.slice(starIdx + 1);
        if (spec.startsWith(prefix) && spec.endsWith(suffix) && spec.length >= prefix.length + suffix.length) {
          matched = spec.slice(prefix.length, spec.length - suffix.length);
        }
      }
      if (matched === null) continue;

      for (const rawTarget of targets) {
        const targetNorm = toPosix(rawTarget);
        const substituted = targetNorm.includes("*") ? targetNorm.replace("*", matched) : targetNorm;
        const joined = cfg.baseDir
          ? posix.join(cfg.baseDir, substituted)
          : substituted;
        const candidate = posix.normalize(joined).replace(/^\.\//, "");
        if (!isWithinPosixDir(candidate, cfg.dir)) continue;
        const hit = resolveJsTsCandidate(candidate, knownFiles);
        if (hit) return hit;
      }
    }
  }
  return null;
}

function resolvePythonAbsoluteTarget(fromFile, spec, knownFiles) {
  if (!PY_ABS_MOD_RE.test(spec)) return null;
  const modPath = spec.replaceAll(".", "/");
  const baseRoots = [];
  const seen = new Set();
  const addBase = (b) => {
    const norm = b ? normalizeRel(b).replace(/\/$/, "") : "";
    if (seen.has(norm)) return;
    seen.add(norm);
    baseRoots.push(norm);
  };

  addBase("");
  addBase("src");
  // Add ancestor directories of the importing file to support sub-project-rooted Python apps.
  let dir = posix.dirname(fromFile);
  let steps = 0;
  while (dir && dir !== "." && steps < 4) {
    addBase(dir);
    addBase(posix.join(dir, "src"));
    const parent = posix.dirname(dir);
    if (parent === dir) break;
    dir = parent;
    steps += 1;
  }

  for (const base of baseRoots) {
    const candidate = base ? `${base}/${modPath}` : modPath;
    if (knownFiles.has(`${candidate}.py`)) return `${candidate}.py`;
    const initPy = `${candidate}/__init__.py`;
    if (knownFiles.has(initPy)) return initPy;
  }
  return null;
}

export function resolveImportTarget(fromFile, rawSpecifier, knownFiles, options = {}) {
  const spec = stripQueryAndHash(rawSpecifier);
  if (!spec) return null;

  // Relative JS/TS specifiers
  if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
    const baseDir = posix.dirname(fromFile);
    const candidate = posix.normalize(posix.join(baseDir, spec)).replace(/^\.\//, "");
    return resolveJsTsCandidate(candidate, knownFiles);
  }

  // Relative Python imports (e.g. ".helpers", "..utils.io")
  if (spec.startsWith(".") && fromFile.endsWith(".py")) {
    const m = spec.match(/^(\.+)(.*)$/);
    if (!m) return null;
    const upLevels = m[1].length - 1;
    let baseDir = posix.dirname(fromFile);
    for (let i = 0; i < upLevels; i++) {
      baseDir = posix.dirname(baseDir);
    }
    const modPath = m[2].replaceAll(".", "/");
    const candidate = posix.normalize(modPath ? posix.join(baseDir, modPath) : baseDir).replace(/^\.\//, "");
    if (knownFiles.has(`${candidate}.py`)) return `${candidate}.py`;
    const initPy = posix.join(candidate, "__init__.py");
    if (knownFiles.has(initPy)) return initPy;
    return null;
  }

  // Absolute internal Python imports (e.g. "engine.execution.pipeline")
  if (fromFile.endsWith(".py") && !spec.startsWith("mod:")) {
    return resolvePythonAbsoluteTarget(fromFile, spec, knownFiles);
  }

  // Relative Rust module declarations emitted by rustAdapter as "mod:<name>"
  if (spec.startsWith("mod:") && fromFile.endsWith(".rs")) {
    const modName = spec.slice(4).trim();
    if (!modName || modName.includes("/") || modName.includes("\\") || modName.includes("..")) {
      return null;
    }
    const baseDir = posix.dirname(fromFile);
    const directCandidates = [
      posix.join(baseDir, `${modName}.rs`),
      posix.join(baseDir, modName, "mod.rs"),
    ];
    const fromBase = posix.basename(fromFile);
    if (fromBase !== "lib.rs" && fromBase !== "main.rs" && fromBase !== "mod.rs") {
      const stem = fromBase.slice(0, -3);
      directCandidates.push(
        posix.join(baseDir, stem, `${modName}.rs`),
        posix.join(baseDir, stem, modName, "mod.rs"),
      );
    }
    for (const raw of directCandidates) {
      const candidate = posix.normalize(raw).replace(/^\.\//, "");
      if (knownFiles.has(candidate)) return candidate;
    }
    return null;
  }

  // TypeScript/JavaScript tsconfig.json path aliases (e.g. "@/*": ["./src/*"])
  const tsConfigs = options?.tsConfigs;
  if (tsConfigs && tsConfigs.length > 0 && !fromFile.endsWith(".py") && !fromFile.endsWith(".rs") && !fromFile.endsWith(".go")) {
    return resolveTsPathAlias(fromFile, spec, knownFiles, tsConfigs);
  }

  return null;
}

function getWorkingTreeChanges(root) {
  const files = new Set();
  const diff = spawnSync("git", ["diff", "--name-only", "HEAD"], { cwd: root, encoding: "utf8" });
  if (diff.status === 0) {
    for (const line of (diff.stdout || "").split(/\r?\n/)) {
      if (line.trim()) files.add(normalizeRel(line.trim()));
    }
  }
  const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  if (untracked.status === 0) {
    for (const line of (untracked.stdout || "").split(/\r?\n/)) {
      if (line.trim()) files.add(normalizeRel(line.trim()));
    }
  }
  return [...files].sort(compareStrings);
}

export function buildReverseGraph(facts, knownFiles, options = {}) {
  const reverseDeps = new Map();
  let unresolvedRelativeImports = 0;
  const tsConfigs = options?.tsConfigs ?? (options?.root ? loadTsPathConfigs(options.root) : []);
  const resolveOpts = tsConfigs.length > 0 ? { tsConfigs } : {};

  for (const fact of facts) {
    if (fact.type !== "import") continue;
    const from = fact.value?.from ? normalizeRel(fact.value.from) : null;
    const to = fact.value?.to ? String(fact.value.to) : null;
    if (!from || !to) continue;

    const target = resolveImportTarget(from, to, knownFiles, resolveOpts);
    if (!target) {
      if (to.startsWith(".")) unresolvedRelativeImports += 1;
      continue;
    }
    if (target === from) continue;
    let importers = reverseDeps.get(target);
    if (!importers) {
      importers = new Set();
      reverseDeps.set(target, importers);
    }
    importers.add(from);
  }

  return { reverseDeps, unresolvedRelativeImports };
}

function collectDependents(directFiles, reverseDeps, maxHops = 2) {
  const visited = new Set(directFiles);
  const directDependents = new Set();
  const transitiveDependents = new Set();

  let frontier = [...directFiles];
  for (let hop = 1; hop <= maxHops && frontier.length > 0; hop++) {
    const nextFrontier = [];
    for (const file of frontier) {
      const importers = reverseDeps.get(file);
      if (!importers) continue;
      for (const imp of importers) {
        if (visited.has(imp)) continue;
        visited.add(imp);
        nextFrontier.push(imp);
        if (hop === 1) directDependents.add(imp);
        else transitiveDependents.add(imp);
      }
    }
    frontier = nextFrontier.sort(compareStrings);
  }

  const hop1 = [...directDependents].sort(compareStrings);
  const hop2 = [...transitiveDependents].sort(compareStrings);
  return {
    directDependents: hop1,
    transitiveDependents: hop2,
    reverseDependencies: [...new Set([...hop1, ...hop2])].sort(compareStrings),
  };
}

function isManifestFile(rel) {
  const base = posix.basename(rel);
  return MANIFEST_NAMES.has(base);
}

function isSchemaFile(rel) {
  return rel.startsWith("docs/schemas/") || rel.endsWith(".schema.json");
}

function collectEntryPoints(facts) {
  const entries = new Set();
  for (const fact of facts) {
    if (fact.type !== "entry_point") continue;
    if (typeof fact.value?.path === "string" && fact.value.path.trim()) {
      const normalized = normalizeRel(fact.value.path.trim());
      entries.add(normalized);
    } else if (typeof fact.provenance?.filePath === "string") {
      entries.add(normalizeRel(fact.provenance.filePath));
    }
  }
  return entries;
}

function computeRiskSummary({ directChangedFiles, reverseDependencies, entryPoints }) {
  const reasons = [];
  const touchedManifests = directChangedFiles.filter(isManifestFile);
  const touchedSchemas = directChangedFiles.filter(isSchemaFile);
  const touchedEntries = directChangedFiles.filter((f) => entryPoints.has(f));
  const depCount = reverseDependencies.length;

  if (touchedManifests.length > 0) {
    reasons.push(`touches manifest(s): ${touchedManifests.join(", ")}`);
  }
  if (touchedSchemas.length > 0) {
    reasons.push(`touches schema(s): ${touchedSchemas.join(", ")}`);
  }
  if (touchedEntries.length > 0) {
    reasons.push(`touches entry point(s): ${touchedEntries.join(", ")}`);
  }
  if (depCount > 0) {
    reasons.push(`${depCount} reverse dependent file(s) impacted`);
  }

  let level = "low";
  if (
    touchedManifests.length > 0 ||
    touchedSchemas.length > 0 ||
    (touchedEntries.length > 0 && depCount > 0) ||
    depCount >= 5
  ) {
    level = "high";
  } else if (touchedEntries.length > 0 || depCount >= 2) {
    level = "medium";
  }

  if (reasons.length === 0) {
    reasons.push("no reverse dependents or critical manifest/schema/entry point changes detected");
  }

  return {
    level,
    reasons,
    touchedManifests,
    touchedSchemas,
    touchedEntries,
    dependentCount: depCount,
  };
}

export function analyzeImpact(root, { files, baseCommit, maxHops = 2, readOnly = false } = {}) {
  let snapshot = readSnapshot(root);
  let scanned = false;
  if (!snapshot) {
    if (readOnly) {
      const scanRes = scanProject(root, { persist: false });
      snapshot = scanRes.snapshot;
    } else {
      scanProject(root);
      snapshot = readSnapshot(root);
    }
    scanned = true;
  }

  const facts = snapshot?.facts ?? [];
  const knownFiles = new Set(Object.keys(snapshot?.index?.files ?? {}));
  for (const f of facts) {
    if (typeof f.provenance?.filePath === "string") {
      knownFiles.add(normalizeRel(f.provenance.filePath));
    }
  }

  let directChangedFiles = [];
  let source = "none";
  if (Array.isArray(files) && files.length > 0) {
    directChangedFiles = [...new Set(files.map(normalizeRel).filter(Boolean))].sort(compareStrings);
    source = "files";
  } else if (baseCommit) {
    const diff = getChangedFiles(root, baseCommit);
    if (!diff.ok) {
      return { ok: false, error: diff.error };
    }
    directChangedFiles = diff.files
      .map(normalizeRel)
      .filter((f) => !isIgnoredPath(f))
      .sort(compareStrings);
    source = `base:${baseCommit}`;
  } else {
    directChangedFiles = getWorkingTreeChanges(root).filter((f) => !isIgnoredPath(f));
    source = "working-tree";
  }

  for (const f of directChangedFiles) knownFiles.add(f);

  const tsConfigs = loadTsPathConfigs(root);
  const { reverseDeps, unresolvedRelativeImports } = buildReverseGraph(facts, knownFiles, { tsConfigs });
  const { directDependents, transitiveDependents, reverseDependencies } = collectDependents(
    directChangedFiles,
    reverseDeps,
    maxHops,
  );

  const indexedTestFiles = new Set(
    facts.filter((f) => f.type === "test_file" && typeof f.value?.path === "string").map((f) => normalizeRel(f.value.path)),
  );
  const candidateFiles = [...new Set([...directChangedFiles, ...reverseDependencies])].sort(compareStrings);
  const affectedTestFiles = candidateFiles.filter((f) => isTestFile(f) || indexedTestFiles.has(f));

  const entryPoints = collectEntryPoints(facts);
  const riskSummary = computeRiskSummary({ directChangedFiles, reverseDependencies, entryPoints });

  return {
    ok: true,
    source,
    scanned,
    directChangedFiles,
    directDependents,
    transitiveDependents,
    reverseDependencies,
    affectedTestFiles,
    riskSummary,
    unresolvedRelativeImports,
  };
}

export function formatImpactReport(result) {
  if (!result.ok) {
    return `impact: ERROR: ${result.error}`;
  }
  const lines = [];
  lines.push(`impact: risk=${result.riskSummary.level.toUpperCase()} source=${result.source}${result.scanned ? " (auto-scanned)" : ""}`);
  lines.push(`impact: changed=${result.directChangedFiles.length} reverseDeps=${result.reverseDependencies.length} (1-hop=${result.directDependents.length}, 2-hop=${result.transitiveDependents.length}) tests=${result.affectedTestFiles.length}`);

  lines.push("");
  lines.push("Direct changed files:");
  if (result.directChangedFiles.length === 0) lines.push("  (none)");
  for (const f of result.directChangedFiles) lines.push(`  - ${f}`);

  lines.push("Reverse dependencies:");
  if (result.reverseDependencies.length === 0) lines.push("  (none)");
  for (const f of result.directDependents) lines.push(`  - [1-hop] ${f}`);
  for (const f of result.transitiveDependents) lines.push(`  - [2-hop] ${f}`);

  lines.push("Affected test files:");
  if (result.affectedTestFiles.length === 0) lines.push("  (none)");
  for (const f of result.affectedTestFiles) lines.push(`  - ${f}`);

  lines.push("Risk summary:");
  for (const r of result.riskSummary.reasons) lines.push(`  - ${r}`);

  if (result.unresolvedRelativeImports > 0) {
    lines.push(`Note: ${result.unresolvedRelativeImports} relative import(s) could not be resolved (e.g. dynamic paths or aliases).`);
  }
  return lines.join("\n");
}
