// Deterministic Change Impact Analysis (Node >=18, ESM, zero runtime dependencies).
// Uses verified `import` facts stored in .ske/memory/project-facts.jsonl (auto-scans if missing).

import { posix } from "node:path";
import { spawnSync } from "node:child_process";
import { getChangedFiles } from "../governance.mjs";
import { isIgnoredPath, isTestFile, toPosix } from "./files.mjs";
import { readSnapshot, scanProject } from "./store.mjs";

const JS_TS_EXTS = [".mjs", ".js", ".cjs", ".ts", ".mts", ".cts", ".tsx", ".jsx", ".astro"];
const MANIFEST_NAMES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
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

export function resolveImportTarget(fromFile, rawSpecifier, knownFiles) {
  const spec = stripQueryAndHash(rawSpecifier);
  if (!spec) return null;

  // Relative JS/TS specifiers
  if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
    const baseDir = posix.dirname(fromFile);
    const candidate = posix.normalize(posix.join(baseDir, spec)).replace(/^\.\//, "");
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

export function buildReverseGraph(facts, knownFiles) {
  const reverseDeps = new Map();
  let unresolvedRelativeImports = 0;

  for (const fact of facts) {
    if (fact.type !== "import") continue;
    const from = fact.value?.from ? normalizeRel(fact.value.from) : null;
    const to = fact.value?.to ? String(fact.value.to) : null;
    if (!from || !to) continue;

    const target = resolveImportTarget(from, to, knownFiles);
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

export function analyzeImpact(root, { files, baseCommit, maxHops = 2 } = {}) {
  let snapshot = readSnapshot(root);
  let scanned = false;
  if (!snapshot) {
    scanProject(root);
    snapshot = readSnapshot(root);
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

  const { reverseDeps, unresolvedRelativeImports } = buildReverseGraph(facts, knownFiles);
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
