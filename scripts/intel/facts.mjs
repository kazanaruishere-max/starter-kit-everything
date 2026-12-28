// Deterministic ProjectFact contract helpers (zero runtime dependencies, ESM).
// Matches docs/schemas/project-fact.schema.json.

export const FACT_TYPES = Object.freeze([
  "git_meta",
  "directory",
  "language",
  "manifest",
  "framework",
  "dependency",
  "entry_point",
  "module",
  "import",
  "test_file",
  "test_runner",
]);

export const CONFIDENCE_LEVELS = Object.freeze(["verified", "inferred", "unknown"]);

const FACT_TYPE_SET = new Set(FACT_TYPES);
const CONFIDENCE_SET = new Set(CONFIDENCE_LEVELS);
const COMMIT_RE = /^[0-9a-f]{7,40}$/;

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function validateFact(fact) {
  const errors = [];
  if (!fact || typeof fact !== "object" || Array.isArray(fact)) {
    return { ok: false, errors: ["fact must be an object"] };
  }
  if (typeof fact.id !== "string" || fact.id.length === 0) {
    errors.push("id must be a non-empty string");
  }
  if (!FACT_TYPE_SET.has(fact.type)) {
    errors.push(`invalid fact type: ${String(fact.type)}`);
  }
  if (fact.value === undefined) {
    errors.push("value must be defined");
  }
  if (!CONFIDENCE_SET.has(fact.confidence)) {
    errors.push(`invalid confidence: ${String(fact.confidence)}`);
  }
  const prov = fact.provenance;
  if (!prov || typeof prov !== "object" || Array.isArray(prov)) {
    errors.push("provenance must be an object");
  } else {
    if (typeof prov.extractor !== "string" || prov.extractor.length === 0) {
      errors.push("provenance.extractor must be a non-empty string");
    }
    if (typeof prov.extractedAt !== "string" || Number.isNaN(Date.parse(prov.extractedAt))) {
      errors.push("provenance.extractedAt must be a valid ISO-8601 timestamp");
    }
    const hasFile = typeof prov.filePath === "string" && prov.filePath.length > 0;
    const hasCommit = typeof prov.commit === "string" && COMMIT_RE.test(prov.commit);
    if (!hasFile && !hasCommit) {
      errors.push("provenance must include at least filePath or valid git commit SHA");
    }
    if (prov.commit !== undefined && !hasCommit) {
      errors.push(`provenance.commit is not a valid SHA: ${String(prov.commit)}`);
    }
    if (prov.filePath !== undefined && !hasFile) {
      errors.push("provenance.filePath must be a non-empty string when provided");
    }
    if (prov.symbol !== undefined && (typeof prov.symbol !== "string" || prov.symbol.length === 0)) {
      errors.push("provenance.symbol must be a non-empty string when provided");
    }
  }
  return { ok: errors.length === 0, errors };
}

export function createFact({ id, type, subject, value, provenance, confidence = "verified" }) {
  const factId = id ?? `${type}:${subject}`;
  const cleanProv = {
    ...(provenance.filePath ? { filePath: provenance.filePath } : {}),
    ...(provenance.symbol ? { symbol: provenance.symbol } : {}),
    ...(provenance.commit ? { commit: provenance.commit } : {}),
    extractedAt: provenance.extractedAt,
    extractor: provenance.extractor,
  };
  const fact = {
    id: factId,
    type,
    value,
    provenance: cleanProv,
    confidence,
  };
  const check = validateFact(fact);
  if (!check.ok) {
    throw new Error(`Invalid ProjectFact (${factId}): ${check.errors.join("; ")}`);
  }
  return Object.freeze({ ...fact, provenance: Object.freeze(cleanProv) });
}

export function sortFacts(facts) {
  return [...facts].sort((a, b) => compareStrings(a.id, b.id));
}
