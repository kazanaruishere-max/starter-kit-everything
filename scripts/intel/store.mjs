// Git-based incremental snapshot storage under .ske/ (zero runtime dependencies).
// Outputs:
//   .ske/state/project.json          - summary, git HEAD, branch, counts
//   .ske/state/index.json            - file hashes & metadata
//   .ske/memory/project-facts.jsonl  - deterministically sorted ProjectFact entries

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../io-utils.mjs";
import { sortFacts, validateFact } from "./facts.mjs";
import {
  detectLanguage,
  getGitChangedFiles,
  getGitMeta,
  hashFile,
  listRepoFiles,
} from "./files.mjs";
import { buildRepoSummaryFacts, SCANNER_EXTRACTOR, scanFile } from "./scanner.mjs";

export const SKE_PATHS = Object.freeze({
  project: ".ske/state/project.json",
  index: ".ske/state/index.json",
  facts: ".ske/memory/project-facts.jsonl",
});

const REPO_LEVEL_TYPES = new Set(["git_meta", "directory", "language"]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function writeFileEnsureDir(fullPath, content) {
  writeFileAtomic(fullPath, content);
}

function readJsonSafe(fullPath) {
  if (!existsSync(fullPath)) return null;
  try {
    return JSON.parse(readFileSync(fullPath, "utf8"));
  } catch {
    return null;
  }
}

export function readFactsJsonl(root) {
  const fullPath = join(root, SKE_PATHS.facts);
  if (!existsSync(fullPath)) return null;
  const facts = [];
  const text = readFileSync(fullPath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (!validateFact(parsed).ok) return null;
      facts.push(parsed);
    } catch {
      return null;
    }
  }
  return facts;
}

export function readSnapshot(root) {
  const project = readJsonSafe(join(root, SKE_PATHS.project));
  const index = readJsonSafe(join(root, SKE_PATHS.index));
  const facts = readFactsJsonl(root);
  if (!project || !index || !facts) return null;
  return { project, index, facts };
}

function buildSortedFileMap(fileObj) {
  const out = {};
  for (const k of Object.keys(fileObj).sort(compareStrings)) {
    out[k] = fileObj[k];
  }
  return out;
}

function countByType(facts) {
  const counts = {};
  for (const f of facts) {
    counts[f.type] = (counts[f.type] ?? 0) + 1;
  }
  const sorted = {};
  for (const k of Object.keys(counts).sort(compareStrings)) sorted[k] = counts[k];
  return sorted;
}

function countLanguages(filesMap) {
  const counts = {};
  for (const entry of Object.values(filesMap)) {
    if (!entry.language) continue;
    counts[entry.language] = (counts[entry.language] ?? 0) + 1;
  }
  const sorted = {};
  for (const k of Object.keys(counts).sort(compareStrings)) sorted[k] = counts[k];
  return sorted;
}

export function scanProject(root, { full = false, extractedAt = new Date().toISOString(), persist = true } = {}) {
  const git = getGitMeta(root);
  const meta = { ...git, extractedAt };
  const currentFiles = listRepoFiles(root, git);
  const currentSet = new Set(currentFiles);

  const prevIndex = full ? null : readJsonSafe(join(root, SKE_PATHS.index));
  const prevFacts = full ? null : readFactsJsonl(root);

  let mode = "full";
  let fallbackReason = null;
  const nextFiles = {};
  const rescanFiles = [];
  const invalidatedFiles = new Set();
  const keptFacts = [];

  const hasValidPrevIndex =
    prevIndex &&
    typeof prevIndex === "object" &&
    !Array.isArray(prevIndex) &&
    prevIndex.files &&
    typeof prevIndex.files === "object" &&
    !Array.isArray(prevIndex.files);

  if (!full && hasValidPrevIndex && prevFacts) {
    if (!prevIndex.extractor || prevIndex.extractor !== SCANNER_EXTRACTOR) {
      fallbackReason = prevIndex.extractor
        ? `extractor changed (${prevIndex.extractor} -> ${SCANNER_EXTRACTOR})`
        : `missing extractor metadata (expected ${SCANNER_EXTRACTOR})`;
    } else {
      let candidates;
      if (git.isRepo) {
        const diffResult = getGitChangedFiles(root, prevIndex.headCommit, { currentCommit: git.commit });
        if (diffResult.fallbackFull) {
          fallbackReason = diffResult.reason;
        } else {
          mode = "incremental";
          candidates = new Set(diffResult.changedFiles);
        }
      } else {
        mode = "incremental";
        candidates = new Set(currentFiles);
      }

      if (mode === "incremental") {
        // Catch any added/removed files not listed by git diff (e.g. ignored changes).
        for (const rel of currentFiles) {
          if (!(rel in prevIndex.files)) candidates.add(rel);
        }
        for (const rel of Object.keys(prevIndex.files)) {
          if (!currentSet.has(rel)) candidates.add(rel);
        }

        Object.assign(nextFiles, prevIndex.files);
        for (const rel of [...candidates].sort(compareStrings)) {
          if (!currentSet.has(rel)) {
            delete nextFiles[rel];
            invalidatedFiles.add(rel);
            continue;
          }
          const { sha256, size } = hashFile(join(root, rel), rel);
          const prev = prevIndex.files[rel];
          if (!prev || prev.sha256 !== sha256) {
            nextFiles[rel] = { sha256, size, language: detectLanguage(rel) };
            rescanFiles.push(rel);
            invalidatedFiles.add(rel);
          }
        }

        for (const f of prevFacts) {
          if (REPO_LEVEL_TYPES.has(f.type)) continue;
          const fp = f.provenance?.filePath;
          if (fp && invalidatedFiles.has(fp)) continue;
          keptFacts.push(f);
        }
      }
    }
  }

  if (mode === "full") {
    for (const rel of currentFiles) {
      const { sha256, size } = hashFile(join(root, rel), rel);
      nextFiles[rel] = { sha256, size, language: detectLanguage(rel) };
      rescanFiles.push(rel);
      invalidatedFiles.add(rel);
    }
  }

  const newFileFacts = [];
  for (const rel of rescanFiles) {
    newFileFacts.push(...scanFile(root, rel, meta));
  }

  const sortedFiles = buildSortedFileMap(nextFiles);
  const summaryFacts = buildRepoSummaryFacts(sortedFiles, meta);
  const allFacts = sortFacts([...keptFacts, ...newFileFacts, ...summaryFacts]);

  const indexDoc = {
    schemaVersion: 1,
    extractor: SCANNER_EXTRACTOR,
    headCommit: git.commit,
    branch: git.branch,
    fileCount: Object.keys(sortedFiles).length,
    indexedAt: extractedAt,
    files: sortedFiles,
  };

  const projectDoc = {
    schemaVersion: 1,
    extractor: SCANNER_EXTRACTOR,
    headCommit: git.commit,
    branch: git.branch,
    isGitRepo: git.isRepo,
    mode,
    ...(fallbackReason ? { fallbackReason } : {}),
    fileCount: Object.keys(sortedFiles).length,
    factCount: allFacts.length,
    languages: countLanguages(sortedFiles),
    factsByType: countByType(allFacts),
    indexedAt: extractedAt,
  };

  if (persist) {
    writeFileEnsureDir(join(root, SKE_PATHS.index), `${JSON.stringify(indexDoc, null, 2)}\n`);
    writeFileEnsureDir(join(root, SKE_PATHS.project), `${JSON.stringify(projectDoc, null, 2)}\n`);
    writeFileEnsureDir(
      join(root, SKE_PATHS.facts),
      allFacts.map((f) => JSON.stringify(f)).join("\n") + (allFacts.length ? "\n" : ""),
    );
  }

  return {
    project: projectDoc,
    ...(persist ? {} : { snapshot: { project: projectDoc, index: indexDoc, facts: allFacts } }),
    stats: {
      mode,
      fallbackReason,
      totalFiles: Object.keys(sortedFiles).length,
      rescannedFiles: rescanFiles.length,
      invalidatedFiles: invalidatedFiles.size,
      totalFacts: allFacts.length,
      keptFacts: keptFacts.length,
      addedFacts: newFileFacts.length + summaryFacts.length,
    },
  };
}
