// Deterministic task-specific context retrieval (v0.2.2).
// Features:
//   - Boundary-aware tokenization (camelCase, snake_case, kebab-case, dot, slash)
//   - EN/ID stopword filtering
//   - Weighted token scoring + exact phrase/bigram bonus + minimum score threshold
//   - 1-hop dependency expansion (import/module/manifest) marked direct_match vs related_dep
//   - Strict token budget enforcement with provenance attached

import { extname, posix } from "node:path";
import { resolveImportTarget } from "./impact.mjs";
import { readSnapshot } from "./store.mjs";

const DEFAULT_BUDGET_TOKENS = 2000;
const MIN_DIRECT_SCORE = 5;
const MAX_SEED_FILES = 6;
const MAX_DIRECT_PER_FILE = 5;
const RELATED_RESERVE_RATIO = 0.25;

// Common Python stdlib modules whose bare import facts dominate polyglot context queries.
const PYTHON_STDLIB_IMPORTS = new Set([
  "__future__", "abc", "argparse", "asyncio", "base64", "bisect", "collections",
  "concurrent", "configparser", "contextlib", "copy", "csv", "ctypes", "dataclasses",
  "datetime", "decimal", "enum", "errno", "fcntl", "fractions", "functools", "gc",
  "glob", "gzip", "hashlib", "heapq", "hmac", "http", "importlib", "inspect", "io",
  "itertools", "json", "logging", "math", "multiprocessing", "numbers", "operator",
  "os", "pathlib", "pickle", "platform", "pprint", "queue", "random", "re", "secrets",
  "select", "shlex", "shutil", "signal", "socket", "sqlite3", "ssl", "stat",
  "statistics", "string", "struct", "subprocess", "sys", "tempfile", "textwrap",
  "threading", "time", "timeit", "traceback", "types", "typing", "unittest", "urllib",
  "uuid", "warnings", "weakref", "xml", "zipfile", "zlib", "zoneinfo",
]);

const EXT_ECOSYSTEM_MAP = Object.freeze({
  ".py": "python",
  ".rs": "rust",
  ".go": "go",
  ".js": "js-ts",
  ".mjs": "js-ts",
  ".cjs": "js-ts",
  ".jsx": "js-ts",
  ".ts": "js-ts",
  ".mts": "js-ts",
  ".cts": "js-ts",
  ".tsx": "js-ts",
  ".astro": "js-ts",
  ".c": "c-cpp",
  ".cc": "c-cpp",
  ".cpp": "c-cpp",
  ".cxx": "c-cpp",
  ".h": "c-cpp",
  ".hh": "c-cpp",
  ".hpp": "c-cpp",
  ".hxx": "c-cpp",
  ".mq5": "mql",
  ".mq4": "mql",
  ".mqh": "mql",
});

const STOP_WORDS = new Set([
  // English
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "in", "on", "at", "to", "of", "for", "with", "by", "from", "as",
  "and", "or", "not", "but", "if", "then", "else", "about", "into",
  "how", "does", "do", "did", "what", "where", "which", "when", "why", "who",
  "can", "could", "will", "would", "should", "may", "might",
  "this", "that", "these", "those", "it", "its", "work", "works", "working",
  // Indonesian
  "ini", "itu", "yang", "dan", "atau", "di", "ke", "dari", "pada", "untuk",
  "dengan", "adalah", "ada", "tidak", "bukan", "juga", "bisa", "dapat",
  "akan", "sudah", "belum", "karena", "bagaimana", "apa", "dimana", "kapan",
  "mengapa", "siapa", "cara", "kerja", "bekerja",
]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function estimateTokens(text) {
  return Math.round(String(text ?? "").replace(/\r\n?/g, "\n").length / 4);
}

export function splitIdentifierTokens(text) {
  if (!text) return [];
  const expanded = String(text)
    // Split camelCase / PascalCase boundaries before lowercasing.
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
  return expanded.match(/[a-z0-9]+/g) ?? [];
}

function tokenizeQuery(query) {
  const allTokens = splitIdentifierTokens(query);
  const filtered = allTokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const terms = [...new Set(filtered.length > 0 ? filtered : allTokens.filter((t) => t.length >= 2))];
  const bigrams = [];
  for (let i = 0; i < filtered.length - 1; i++) {
    bigrams.push(`${filtered[i]} ${filtered[i + 1]}`);
  }
  return { terms, bigrams: [...new Set(bigrams)], phrase: filtered.join(" ") };
}

function buildFieldTokens(text) {
  const tokens = splitIdentifierTokens(text);
  return {
    tokens,
    set: new Set(tokens),
    normalized: tokens.join(" "),
  };
}

function scoreField(field, term) {
  if (field.set.has(term)) return 1.0; // exact token match
  if (term.length >= 3) {
    for (const tok of field.tokens) {
      if (tok.startsWith(term) || (tok.length >= 4 && term.startsWith(tok))) return 0.5;
    }
  }
  return 0;
}

function scoreFact(fact, { terms, bigrams, phrase }) {
  if (terms.length === 0) return 0;
  const fileField = buildFieldTokens(fact.provenance?.filePath ?? "");
  const symbolField = buildFieldTokens(fact.provenance?.symbol ?? "");
  const typeField = buildFieldTokens(fact.type ?? "");
  const idField = buildFieldTokens(fact.id ?? "");
  const valueField = buildFieldTokens(JSON.stringify(fact.value));

  let score = 0;
  let matchedTerms = 0;

  for (const term of terms) {
    const fHit = scoreField(fileField, term) * 6;
    const sHit = scoreField(symbolField, term) * 6;
    const tHit = scoreField(typeField, term) * 3;
    const iHit = scoreField(idField, term) * 3;
    const vHit = scoreField(valueField, term) * 2;
    const best = Math.max(fHit, sHit, tHit, iHit, vHit);
    if (best > 0) {
      matchedTerms += 1;
      // Use strongest field hit + modest reinforcement for additional field hits.
      score += best + Math.min(2, (fHit + sHit + tHit + iHit + vHit - best) * 0.15);
    }
  }

  // Prefer facts where both filePath and symbol/value align over filePath-only hits.
  const hasFileHit = terms.some((t) => scoreField(fileField, t) > 0);
  const hasSymbolOrValHit = terms.some((t) => scoreField(symbolField, t) > 0 || scoreField(valueField, t) > 0);
  if (hasFileHit && hasSymbolOrValHit && symbolField.tokens.length > 0) {
    score += 2;
  } else if (hasFileHit && !hasSymbolOrValHit && matchedTerms === 1) {
    score *= 0.85;
  }

  // Require stronger multi-term alignment when query has multiple meaningful terms.
  if (terms.length >= 2 && matchedTerms === terms.length) {
    score += 4;
  }

  // Exact phrase / bigram bonuses on high-signal fields.
  const combinedHeader = `${fileField.normalized} ${symbolField.normalized} ${idField.normalized}`.trim();
  const combinedAll = `${combinedHeader} ${valueField.normalized}`.trim();

  if (phrase && phrase.includes(" ")) {
    if (combinedHeader.includes(phrase)) score += 6;
    else if (combinedAll.includes(phrase)) score += 3;
  }
  for (const bg of bigrams) {
    if (combinedHeader.includes(bg)) score += 4;
    else if (combinedAll.includes(bg)) score += 2;
  }

  return Math.round(score * 100) / 100;
}

function findNearestManifest(relFile, manifestFiles) {
  let dir = posix.dirname(relFile);
  while (true) {
    for (const name of ["package.json", "pyproject.toml", "Cargo.toml", "go.mod"]) {
      const candidate = dir === "." ? name : `${dir}/${name}`;
      if (manifestFiles.has(candidate)) return candidate;
    }
    if (dir === "." || dir === "") break;
    const next = posix.dirname(dir);
    if (next === dir) break;
    dir = next;
  }
  return null;
}

function collectOneHopFacts(directItems, allFacts, knownFiles, queryTerms = []) {
  const manifestFiles = new Set(
    allFacts.filter((f) => f.type === "manifest" && f.provenance?.filePath).map((f) => f.provenance.filePath),
  );
  const seedFiles = [];
  const seenSeed = new Set();
  for (const item of directItems) {
    const fp = item.fact.provenance?.filePath;
    if (!fp || !knownFiles.has(fp) || seenSeed.has(fp)) continue;
    seenSeed.add(fp);
    seedFiles.push(fp);
    if (seedFiles.length >= MAX_SEED_FILES) break;
  }

  const directIds = new Set(directItems.map((d) => d.fact.id));
  const relatedFiles = new Set();
  const relatedIds = new Set();

  // Collect direct imports (outgoing & incoming) and nearest manifests.
  for (const seed of seedFiles) {
    const manifest = findNearestManifest(seed, manifestFiles);
    if (manifest) relatedFiles.add(manifest);
  }

  for (const f of allFacts) {
    if (f.type !== "import" || !f.value?.from || !f.value?.to) continue;
    const from = f.value.from;
    const resolvedTo = resolveImportTarget(from, f.value.to, knownFiles);
    if (seenSeed.has(from)) {
      if (!directIds.has(f.id) && !isStdlibNoiseFact(f, queryTerms)) relatedIds.add(f.id);
      if (resolvedTo && !seenSeed.has(resolvedTo)) relatedFiles.add(resolvedTo);
    } else if (resolvedTo && seenSeed.has(resolvedTo)) {
      if (!directIds.has(f.id) && !isStdlibNoiseFact(f, queryTerms)) relatedIds.add(f.id);
      relatedFiles.add(from);
    }
  }

  const expanded = [];
  for (const f of allFacts) {
    if (directIds.has(f.id)) continue;
    const fp = f.provenance?.filePath;
    const isConnectedImport = relatedIds.has(f.id);
    const isSeedExport = fp && seenSeed.has(fp) && f.type === "module" && !f.provenance?.symbol;
    const isRelatedManifest = fp && relatedFiles.has(fp) && f.type === "manifest";
    const isRelatedExport = fp && relatedFiles.has(fp) && f.type === "module" && !f.provenance?.symbol;

    if (isConnectedImport || isSeedExport || isRelatedManifest || isRelatedExport) {
      const priority = isRelatedManifest ? 3 : isSeedExport ? 2 : isConnectedImport ? 2 : 1;
      expanded.push({ fact: f, score: 0, reason: "related_dep", _priority: priority });
    }
  }

  return expanded.sort((a, b) => (b._priority - a._priority) || compareStrings(a.fact.id, b.fact.id));
}

function formatProvenance(prov) {
  const parts = [];
  if (prov.filePath) parts.push(prov.filePath);
  if (prov.symbol) parts.push(`#${prov.symbol}`);
  if (prov.commit) parts.push(`@${prov.commit.slice(0, 7)}`);
  parts.push(`via:${prov.extractor}`);
  return parts.join(" ");
}

function formatFactLine(fact, reason = fact._reason ?? "direct_match") {
  return `- [${reason}] [${fact.confidence}] (${fact.type}) ${JSON.stringify(fact.value)} | prov: ${formatProvenance(fact.provenance)}`;
}

function isStdlibNoiseFact(fact, queryTerms) {
  if (fact.type !== "import") return false;
  const target = String(fact.value?.to ?? "").trim();
  if (!target || target.startsWith(".")) return false;
  const fp = fact.provenance?.filePath ?? "";
  const isPython = fact.value?.language === "python" || extname(fp).toLowerCase() === ".py";
  if (!isPython) return false;
  const rootMod = target.split(".")[0].toLowerCase();
  if (!PYTHON_STDLIB_IMPORTS.has(rootMod)) return false;
  // Keep stdlib import fact only if the query explicitly asks for that module name.
  return !queryTerms.includes(rootMod);
}

function getFactLanguageBucket(fact) {
  const fp = fact.provenance?.filePath ?? "";
  const ext = extname(fp).toLowerCase();
  if (ext && ext in EXT_ECOSYSTEM_MAP) return EXT_ECOSYSTEM_MAP[ext];
  const lang = fact.value?.language;
  if (typeof lang === "string" && lang.trim()) return lang.trim().toLowerCase();
  return null;
}

function orderDirectCrossLanguage(directItems) {
  const buckets = new Map();
  const nonLangItems = [];
  for (const item of directItems) {
    const bucket = getFactLanguageBucket(item.fact);
    if (!bucket) {
      nonLangItems.push(item);
      continue;
    }
    let list = buckets.get(bucket);
    if (!list) {
      list = [];
      buckets.set(bucket, list);
    }
    list.push(item);
  }
  // Preserve exact original ordering for single-language repositories.
  if (buckets.size < 2) return directItems;

  const bucketKeys = [...buckets.keys()].sort((a, b) => {
    const topA = buckets.get(a)[0];
    const topB = buckets.get(b)[0];
    return (topB.score - topA.score) || compareStrings(a, b);
  });

  const interleaved = [];
  let round = 0;
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const key of bucketKeys) {
      const list = buckets.get(key);
      if (round < list.length) {
        interleaved.push(list[round]);
        remaining = true;
      }
    }
    round += 1;
  }

  return [...interleaved, ...nonLangItems];
}

export function retrieveContext(root, { task, budgetTokens = DEFAULT_BUDGET_TOKENS } = {}) {
  const snapshot = readSnapshot(root);
  if (!snapshot) {
    return {
      ok: false,
      error: "No project intelligence snapshot found under .ske/. Run 'node scripts/ske.mjs scan' first.",
    };
  }

  const budget = Number.isInteger(budgetTokens) && budgetTokens > 0
    ? budgetTokens
    : DEFAULT_BUDGET_TOKENS;
  const parsed = tokenizeQuery(task);
  const knownFiles = new Set(Object.keys(snapshot.index?.files ?? {}));

  const direct = snapshot.facts
    .filter((fact) => !isStdlibNoiseFact(fact, parsed.terms))
    .map((fact) => ({ fact, score: scoreFact(fact, parsed), reason: "direct_match" }))
    .filter((item) => item.score >= MIN_DIRECT_SCORE)
    .sort((a, b) => (b.score - a.score) || compareStrings(a.fact.id, b.fact.id));

  const expanded = direct.length > 0
    ? collectOneHopFacts(direct, snapshot.facts, knownFiles, parsed.terms)
    : [];

  const candidates = [...direct, ...expanded];
  const orderedDirect = orderDirectCrossLanguage(direct);

  const headerObj = {
    task: String(task ?? ""),
    headCommit: snapshot.project.headCommit,
    branch: snapshot.project.branch,
    budgetTokens: budget,
  };
  let usedTokens = estimateTokens(JSON.stringify(headerObj)) + 28;
  const selectedDirect = [];
  const selectedRelated = [];
  const deferredDirect = [];
  const perFileCount = new Map();
  let truncated = false;

  const hasRelated = expanded.length > 0;
  const directBudgetCap = hasRelated
    ? Math.max(usedTokens, Math.floor(budget * (1 - RELATED_RESERVE_RATIO)))
    : budget;

  // Pass 1: select top direct matches (round-robin across languages when polyglot)
  // with per-file diversity cap and optional reserve for related_dep.
  for (const item of orderedDirect) {
    const fp = item.fact.provenance?.filePath ?? "__global__";
    const count = perFileCount.get(fp) ?? 0;
    if (count >= MAX_DIRECT_PER_FILE) {
      deferredDirect.push(item);
      continue;
    }
    const cost = estimateTokens(formatFactLine(item.fact, item.reason)) + 1;
    if (usedTokens + cost > directBudgetCap) {
      deferredDirect.push(item);
      continue;
    }
    selectedDirect.push({ ...item.fact, _score: item.score, _reason: item.reason });
    perFileCount.set(fp, count + 1);
    usedTokens += cost;
  }

  // Pass 2: pull 1-hop related_dep facts using reserved + remaining budget.
  for (const item of expanded) {
    const cost = estimateTokens(formatFactLine(item.fact, item.reason)) + 1;
    if (usedTokens + cost > budget) {
      truncated = true;
      continue;
    }
    selectedRelated.push({ ...item.fact, _score: item.score, _reason: item.reason });
    usedTokens += cost;
  }

  // Pass 3: backfill remaining budget with deferred direct matches.
  for (const item of deferredDirect) {
    const cost = estimateTokens(formatFactLine(item.fact, item.reason)) + 1;
    if (usedTokens + cost > budget) {
      truncated = true;
      continue;
    }
    selectedDirect.push({ ...item.fact, _score: item.score, _reason: item.reason });
    usedTokens += cost;
  }

  const selected = [...selectedDirect, ...selectedRelated];
  const directCount = selectedDirect.length;
  const relatedCount = selectedRelated.length;

  return {
    ok: true,
    task: String(task ?? ""),
    terms: parsed.terms,
    bigrams: parsed.bigrams,
    headCommit: snapshot.project.headCommit,
    branch: snapshot.project.branch,
    budgetTokens: budget,
    estimatedTokens: usedTokens,
    totalMatches: candidates.length,
    directCount,
    relatedCount,
    truncated,
    facts: selected,
  };
}

export function formatContextMarkdown(result) {
  const lines = [
    `# SKE Context`,
    `task: ${result.task}`,
    `head: ${result.headCommit ? result.headCommit.slice(0, 7) : "none"} (${result.branch ?? "unknown"})`,
    `budget: ~${result.estimatedTokens} / ${result.budgetTokens} tokens (${result.facts.length}/${result.totalMatches} facts: ${result.directCount} direct_match, ${result.relatedCount} related_dep${result.truncated ? ", truncated" : ""})`,
    ``,
  ];
  if (result.facts.length === 0) {
    lines.push("No matching facts met the minimum relevance threshold within the requested budget.");
  } else {
    for (const f of result.facts) {
      lines.push(formatFactLine(f, f._reason));
    }
  }
  return lines.join("\n");
}
