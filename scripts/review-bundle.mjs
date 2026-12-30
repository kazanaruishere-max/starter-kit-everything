// Read-only, reproducible review bundle engine for `ske review --diff`.
// Pure ESM, Node >= 18, zero runtime dependencies.
// Never executes target-repository scripts or mutates the git index/working tree.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { countDocPlaceholders, inspectProjectDocs, parseDocFrontmatter } from "./docs-engine.mjs";
import { assertSafeFileInRoot, checkSafePathInRoot, toPosix } from "./fs-safe.mjs";
import { scanContentForSecrets } from "./security.mjs";

export const REVIEW_BUNDLE_SCHEMA_VERSION = 1;
export const DEFAULT_MAX_BYTES = 500000;
export const AGENT_FRIENDLY_MAX_BYTES = 64000;
export const MAX_GIT_BUFFER_BYTES = 32 * 1024 * 1024;
export const EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const FULL_SHA_RE = /^[0-9a-f]{40}$/i;
const SENSITIVE_NAME_PATTERNS = [
  /^\.env$/i,
  /^\.env\.(?!example$|sample$|template$).+/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.jks$/i,
  /^id_rsa(?:\..+)?$/i,
  /^id_ed25519(?:\..+)?$/i,
  /^id_ecdsa(?:\..+)?$/i,
  /^id_dsa(?:\..+)?$/i,
  /^credentials\.json$/i,
  /^service-account.*\.json$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
];

const INTERNAL_SKIP_PREFIXES = [".ske/", ".handoff/reviews/"];

const REVIEWER_CONTRACT = {
  findingSchemaVersion: 1,
  requiredFindingFields: [
    "severity",
    "category",
    "file",
    "line",
    "finding",
    "evidence",
    "recommendation",
    "confidence",
  ],
  rules: [
    "Base every finding strictly on diff hunks, relevant docs, or commit-bound evidence in this bundle.",
    "Do not treat STALE or UNVERIFIED evidence as passing.",
    "Do not assume excluded sensitive files or truncated patches are clean.",
    "Report exact repo-relative POSIX file paths and 1-indexed line numbers (or null for file-level).",
  ],
};

function runGit(root, args, { allowFail = false, encoding = "utf8" } = {}) {
  // Always disable fsmonitor to avoid executing hooks configured in the target repository.
  const fullArgs = ["-c", "core.fsmonitor=false", ...args];
  try {
    const out = execFileSync("git", fullArgs, {
      cwd: root,
      encoding,
      maxBuffer: MAX_GIT_BUFFER_BYTES,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout: out };
  } catch (err) {
    if (allowFail) {
      return {
        ok: false,
        status: typeof err.status === "number" ? err.status : 1,
        stderr: err.stderr ? String(err.stderr).trim() : String(err.message),
      };
    }
    const detail = err.stderr ? String(err.stderr).trim() : String(err.message);
    throw new Error(`git ${args[0]} failed: ${detail}`);
  }
}

export function isSensitivePath(relPath) {
  const posix = toPosix(relPath);
  const name = basename(posix);
  return SENSITIVE_NAME_PATTERNS.some((re) => re.test(name));
}

function isInternalSkipPath(relPath) {
  const posix = toPosix(relPath);
  return INTERNAL_SKIP_PREFIXES.some((prefix) => posix === prefix.slice(0, -1) || posix.startsWith(prefix));
}

function validateGitRefToken(ref, label = "ref") {
  const s = String(ref ?? "").trim();
  if (!s) {
    return { ok: false, error: `Invalid ${label}: value must be non-empty.` };
  }
  if (s.startsWith("-")) {
    return {
      ok: false,
      error: `Invalid ${label} '${s}': ref must not start with '-' (option injection rejected).`,
    };
  }
  if (/[\0\r\n\t ]/.test(s)) {
    return { ok: false, error: `Invalid ${label} '${s}': ref must not contain whitespace or control characters.` };
  }
  return { ok: true, value: s };
}

export function parseDiffSpec(diffSpec) {
  if (diffSpec == null || diffSpec === "" || diffSpec === true) {
    return { ok: true, mode: "working-tree", spec: "HEAD", baseRef: "HEAD", headRef: null };
  }
  const raw = String(diffSpec).trim();
  if (!raw) {
    return { ok: true, mode: "working-tree", spec: "HEAD", baseRef: "HEAD", headRef: null };
  }
  if (raw.startsWith("-")) {
    return {
      ok: false,
      error: `Invalid --diff target '${raw}': ref must not start with '-' (option injection rejected).`,
    };
  }
  if (raw.includes("...")) {
    const parts = raw.split("...");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return {
        ok: false,
        error: `Invalid three-dot diff spec '${raw}'. Expected '<base>...<head>'.`,
      };
    }
    const baseCheck = validateGitRefToken(parts[0], "base ref");
    if (!baseCheck.ok) return baseCheck;
    const headCheck = validateGitRefToken(parts[1], "head ref");
    if (!headCheck.ok) return headCheck;
    return {
      ok: true,
      mode: "three-dot",
      spec: `${baseCheck.value}...${headCheck.value}`,
      baseRef: baseCheck.value,
      headRef: headCheck.value,
    };
  }
  const singleCheck = validateGitRefToken(raw, "base ref");
  if (!singleCheck.ok) return singleCheck;
  return {
    ok: true,
    mode: "ref-to-working-tree",
    spec: singleCheck.value,
    baseRef: singleCheck.value,
    headRef: null,
  };
}

export function validateMaxBytes(rawValue) {
  if (rawValue == null) return { ok: true, value: DEFAULT_MAX_BYTES };
  const s = String(rawValue).trim();
  if (!/^\d+$/.test(s)) {
    return { ok: false, error: `Invalid --max-bytes '${s}': must be a positive integer.` };
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1) {
    return { ok: false, error: `Invalid --max-bytes '${s}': must be a positive integer >= 1.` };
  }
  return { ok: true, value: n };
}

function resolveCommitSha(root, ref) {
  const res = runGit(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`], { allowFail: true });
  if (!res.ok) return null;
  const sha = res.stdout.trim().toLowerCase();
  return FULL_SHA_RE.test(sha) ? sha : null;
}

function inspectGitRepository(root) {
  const inside = runGit(root, ["rev-parse", "--is-inside-work-tree"], { allowFail: true });
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return { isGitRepo: false, unborn: true, headCommit: null, branch: null, dirty: false };
  }
  const headCommit = resolveCommitSha(root, "HEAD");
  const unborn = headCommit === null;
  const branchRes = runGit(root, ["branch", "--show-current"], { allowFail: true });
  const branch = branchRes.ok && branchRes.stdout.trim() ? branchRes.stdout.trim() : null;
  const statusRes = runGit(root, ["status", "--porcelain", "-z", "--untracked-files=normal"], { allowFail: true });
  const dirty = statusRes.ok && statusRes.stdout.split("\0").filter(Boolean).some((entry) => {
    const filePart = entry.slice(3);
    return filePart && !isInternalSkipPath(filePart);
  });
  return { isGitRepo: true, unborn, headCommit, branch, dirty };
}

function parseNameStatusZ(output) {
  const entries = [];
  const tokens = output.split("\0").filter((t) => t.length > 0);
  let i = 0;
  while (i < tokens.length) {
    const statusRaw = tokens[i++];
    const code = statusRaw[0];
    if (code === "R" || code === "C") {
      const oldPath = toPosix(tokens[i++] ?? "");
      const newPath = toPosix(tokens[i++] ?? "");
      if (newPath) {
        entries.push({
          status: code === "R" ? "renamed" : "added",
          path: newPath,
          oldPath: oldPath || undefined,
        });
      }
    } else {
      const p = toPosix(tokens[i++] ?? "");
      if (!p) continue;
      let status = "modified";
      if (code === "A") status = "added";
      else if (code === "D") status = "deleted";
      else if (code === "M" || code === "T") status = "modified";
      entries.push({ status, path: p });
    }
  }
  return entries;
}

function parseNumstatZ(output) {
  const map = new Map();
  const tokens = output.split("\0").filter((t) => t.length > 0);
  let i = 0;
  while (i < tokens.length) {
    const rec = tokens[i++];
    const firstTab = rec.indexOf("\t");
    if (firstTab === -1) continue;
    const secondTab = rec.indexOf("\t", firstTab + 1);
    if (secondTab === -1) continue;
    const insStr = rec.slice(0, firstTab);
    const delStr = rec.slice(firstTab + 1, secondTab);
    let filePath = rec.slice(secondTab + 1);
    if (!filePath && i + 1 < tokens.length) {
      // Rename format under -z: "ins\tdel\t\0oldPath\0newPath\0"
      i += 1; // skip oldPath
      filePath = tokens[i++] ?? "";
    }
    const isBinary = insStr === "-" || delStr === "-";
    map.set(toPosix(filePath), {
      insertions: isBinary ? 0 : (Number.parseInt(insStr, 10) || 0),
      deletions: isBinary ? 0 : (Number.parseInt(delStr, 10) || 0),
      binary: isBinary,
    });
  }
  return map;
}

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function isBufferBinary(buf) {
  const sample = buf.subarray(0, Math.min(buf.length, 8000));
  return sample.includes(0);
}

function buildSyntheticAddedPatch(relPath, content) {
  const normalized = content.replace(/\r\n/g, "\n");
  const hasTrailingNewline = normalized.endsWith("\n");
  const rawLines = normalized.length === 0 ? [] : normalized.split("\n");
  if (hasTrailingNewline) rawLines.pop();
  const lineCount = rawLines.length;
  const header = [
    `diff --git a/${relPath} b/${relPath}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${relPath}`,
    lineCount > 0 ? `@@ -0,0 +1,${lineCount} @@` : "@@ -0,0 +0,0 @@",
  ];
  const body = rawLines.map((l) => `+${l}`);
  return {
    patch: [...header, ...body].join("\n"),
    insertions: lineCount,
    deletions: 0,
  };
}

function readGitBlobMeta(root, spec) {
  const res = runGit(root, ["cat-file", "-s", spec], { allowFail: true });
  const sizeBytes = res.ok ? Number.parseInt(res.stdout.trim(), 10) || 0 : 0;
  const raw = runGit(root, ["show", spec], { allowFail: true, encoding: "buffer" });
  const sha256 = raw.ok ? sha256Buffer(raw.stdout) : null;
  return { sizeBytes, sha256 };
}

function detectGitleaks() {
  try {
    execFileSync("gitleaks", ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return true;
  } catch {
    return false;
  }
}

function scanPatchWithGitleaks(patchText) {
  try {
    execFileSync("gitleaks", ["stdin", "--no-banner", "--redact"], {
      input: patchText,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { ok: true, findings: 0 };
  } catch (err) {
    if (err && typeof err.status === "number" && err.status === 1) {
      return { ok: true, findings: 1 };
    }
    return { ok: false, findings: 0 };
  }
}

function selectRelevantDocs(root, changedPaths, limitations) {
  const inspection = inspectProjectDocs(root);
  const pathsLower = changedPaths.map((p) => toPosix(p).toLowerCase());

  const touches = {
    security: pathsLower.some((p) =>
      /(auth|login|session|token|secret|crypto|security|permission|rbac|guard|package\.json|lock|middleware|security\.mjs)/.test(p),
    ),
    api: pathsLower.some((p) => /(api|route|endpoint|controller|graphql|rpc|server)/.test(p)),
    ui: pathsLower.some((p) => /(\.css|\.scss|\.tsx|\.jsx|\.vue|\.svelte|\.html|component|design|theme|layout|style|ui\/)/.test(p)),
    data: pathsLower.some((p) => /(schema|migrat|\.sql|prisma|drizzle|database|\/db\/|model|store|repository)/.test(p)),
    ops: pathsLower.some((p) => /(\.github\/|dockerfile|docker-compose|deploy|terraform|helm|k8s|\/ci\/|ops\/|runbook)/.test(p)),
    architecture: pathsLower.some((p) => /(scripts\/|src\/|lib\/|core\/|package\.json|architecture)/.test(p)),
    prd: pathsLower.some((p) => /(readme\.md|prd\.md|feature|spec|src\/|scripts\/)/.test(p)),
  };

  const relevanceReasons = new Map();
  if (touches.security) {
    relevanceReasons.set("docs/SECURITY.md", "Changed files touch auth, security, crypto, dependency, or guard surfaces.");
    relevanceReasons.set("docs/ARCHITECTURE.md", "Security-sensitive changes should be reviewed against system boundaries.");
  }
  if (touches.api) {
    relevanceReasons.set("docs/API_SPEC.md", "Changed files touch API, routing, or server surfaces.");
    relevanceReasons.set("docs/SECURITY.md", relevanceReasons.get("docs/SECURITY.md") || "API surface changes require security boundary review.");
  }
  if (touches.ui) {
    relevanceReasons.set("docs/DESIGN_SYSTEM.md", "Changed files touch UI, styling, or component surfaces.");
    relevanceReasons.set("docs/PRD.md", "UI changes should align with product requirements.");
  }
  if (touches.data) {
    relevanceReasons.set("docs/DATA_MODEL.md", "Changed files touch data schema, migrations, or persistence.");
    relevanceReasons.set("docs/ARCHITECTURE.md", relevanceReasons.get("docs/ARCHITECTURE.md") || "Data-layer changes affect system architecture.");
  }
  if (touches.ops) {
    relevanceReasons.set("docs/OPERATIONS.md", "Changed files touch CI/CD, deployment, or operational config.");
    relevanceReasons.set("docs/SECURITY.md", relevanceReasons.get("docs/SECURITY.md") || "Operational changes may affect security posture.");
  }
  if (touches.architecture && !relevanceReasons.has("docs/ARCHITECTURE.md")) {
    relevanceReasons.set("docs/ARCHITECTURE.md", "Changed files modify core source modules or scripts.");
  }
  if (touches.prd && !relevanceReasons.has("docs/PRD.md")) {
    relevanceReasons.set("docs/PRD.md", "Included to verify scope against product requirements.");
  }

  const relevantDocs = [];
  for (const docMeta of inspection.docs) {
    const reason = relevanceReasons.get(docMeta.path);
    if (!reason) {
      if (docMeta.exists) {
        limitations.push(`Skipped doc not relevant to changed paths: ${docMeta.path}`);
      }
      continue;
    }
    if (!docMeta.exists) {
      limitations.push(`Relevant doc not found: ${docMeta.path}`);
      continue;
    }
    if (docMeta.placeholders > 0 || docMeta.status === "DRAFT" || docMeta.status === "NEEDS_UPDATE" || docMeta.status === "MISSING_FRONTMATTER") {
      limitations.push(
        `Skipped unverified/draft doc: ${docMeta.path} (status=${docMeta.status ?? "unknown"}, placeholders=${docMeta.placeholders}).`,
      );
      continue;
    }
    const safe = assertSafeFileInRoot(root, docMeta.path, { mustExist: true, rejectSymlink: true });
    if (!safe.ok) {
      limitations.push(`Skipped unsafe doc path: ${docMeta.path} (${safe.error}).`);
      continue;
    }
    const content = readFileSync(safe.fullPath, "utf8");
    relevantDocs.push({
      path: docMeta.path,
      status: docMeta.status,
      includedReason: reason,
      content,
      truncated: false,
    });
  }

  // Check relevant ADRs under docs/adr/
  const adrDir = join(root, "docs/adr");
  if (existsSync(adrDir)) {
    const keywords = new Set(
      pathsLower
        .flatMap((p) => basename(p, "").split(/[^a-z0-9]+/))
        .filter((w) => w.length >= 4 && !["test", "spec", "index", "main", "utils", "json", "yaml"].includes(w)),
    );
    let adrEntries = [];
    try {
      adrEntries = readdirSync(adrDir).filter((n) => /^ADR-.*\.md$/i.test(n) && !/template/i.test(n)).sort();
    } catch {
      adrEntries = [];
    }
    for (const file of adrEntries) {
      const rel = `docs/adr/${file}`;
      const lowerName = file.toLowerCase();
      const matched = [...keywords].find((kw) => lowerName.includes(kw));
      if (!matched) continue;
      const safe = assertSafeFileInRoot(root, rel, { mustExist: true, rejectSymlink: true });
      if (!safe.ok) continue;
      const content = readFileSync(safe.fullPath, "utf8");
      const placeholders = countDocPlaceholders(content);
      const fm = parseDocFrontmatter(content);
      if (placeholders > 0 || fm.status === "DRAFT") {
        limitations.push(`Skipped unverified/draft ADR: ${rel} (status=${fm.status ?? "unknown"}, placeholders=${placeholders}).`);
        continue;
      }
      relevantDocs.push({
        path: rel,
        status: fm.status || "ACCEPTED",
        includedReason: `ADR filename matches changed path keyword '${matched}'.`,
        content,
        truncated: false,
      });
    }
  }

  relevantDocs.sort((a, b) => a.path.localeCompare(b.path));
  return relevantDocs;
}

function collectEvidence(root, headCommit, evidencePaths, limitations) {
  const candidates = [];

  if (Array.isArray(evidencePaths) && evidencePaths.length > 0) {
    for (const raw of evidencePaths) {
      const safe = assertSafeFileInRoot(root, raw, { mustExist: true, rejectSymlink: true });
      if (!safe.ok) {
        limitations.push(`Skipped evidence path '${raw}': ${safe.error}`);
        continue;
      }
      candidates.push(safe);
    }
  } else {
    const evDir = join(root, ".handoff/evidence");
    if (existsSync(evDir)) {
      let names = [];
      try {
        names = readdirSync(evDir).filter((n) => n.endsWith(".json")).sort();
      } catch {
        names = [];
      }
      for (const n of names) {
        const rel = `.handoff/evidence/${n}`;
        const safe = assertSafeFileInRoot(root, rel, { mustExist: true, rejectSymlink: true });
        if (safe.ok) candidates.push(safe);
      }
    }
  }

  const evidence = [];
  for (const item of candidates) {
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(item.fullPath, "utf8"));
    } catch (err) {
      limitations.push(`Skipped invalid JSON evidence file: ${item.relPath} (${err.message}).`);
      continue;
    }
    const records = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.evidence) ? parsed.evidence : [parsed]);

    for (const rec of records) {
      if (!rec || typeof rec !== "object") continue;
      const command = typeof rec.command === "string" && rec.command.trim() ? rec.command.trim() : null;
      if (!command) {
        limitations.push(`Skipped evidence record without 'command' in ${item.relPath}.`);
        continue;
      }
      const exitCode = Number.isInteger(rec.exitCode) ? rec.exitCode : null;
      const rawCommit = typeof rec.commit === "string" ? rec.commit.trim().toLowerCase() : "";
      const commit = FULL_SHA_RE.test(rawCommit) ? rawCommit : null;
      const timestamp = typeof rec.timestamp === "string" && rec.timestamp.trim() ? rec.timestamp.trim() : null;

      let status;
      let stale;
      if (!commit || !headCommit) {
        status = "UNVERIFIED";
        stale = true;
        limitations.push(`Evidence UNVERIFIED (missing commit SHA): ${item.relPath} (${command}).`);
      } else if (commit !== headCommit) {
        status = "STALE";
        stale = true;
        limitations.push(
          `Evidence STALE (commit ${commit.slice(0, 8)} !== head ${headCommit.slice(0, 8)}): ${item.relPath} (${command}).`,
        );
      } else {
        stale = false;
        status = exitCode === 0 ? "PASS" : "FAIL";
      }

      evidence.push({
        source: item.relPath,
        commit,
        command,
        exitCode,
        status,
        timestamp,
        stale,
      });
    }
  }

  evidence.sort((a, b) => {
    const c1 = a.source.localeCompare(b.source);
    if (c1 !== 0) return c1;
    const c2 = (a.commit || "").localeCompare(b.commit || "");
    if (c2 !== 0) return c2;
    return a.command.localeCompare(b.command);
  });

  return evidence;
}

function computeContentHash(bundle) {
  const canonical = {
    schemaVersion: bundle.schemaVersion,
    diffSpec: bundle.diffSpec,
    targetMode: bundle.targetMode,
    baseRef: bundle.baseRef,
    mergeBase: bundle.mergeBase,
    headCommit: bundle.headCommit,
    repository: bundle.repository,
    maxBytes: bundle.maxBytes,
    secretScan: bundle.secretScan,
    changeSummary: bundle.changeSummary,
    files: bundle.files,
    relevantDocs: bundle.relevantDocs,
    evidence: bundle.evidence,
    limitations: bundle.limitations,
    findings: bundle.findings,
  };
  return createHash("sha256").update(JSON.stringify(canonical), "utf8").digest("hex");
}

function measureSerializedBytes(bundle) {
  const serialized = JSON.stringify(bundle, null, 2);
  return Buffer.byteLength(serialized, "utf8");
}

function applyMaxBytesBudget(bundle, maxBytes) {
  const updateSizes = () => {
    bundle.byteSize = measureSerializedBytes(bundle);
    bundle.estimatedTokens = Math.round(bundle.byteSize / 4);
    bundle.byteSize = measureSerializedBytes(bundle);
    bundle.estimatedTokens = Math.round(bundle.byteSize / 4);
  };

  updateSizes();
  if (bundle.byteSize <= maxBytes) return;

  // Priority 5 (drop first): test evidence
  while (bundle.byteSize > maxBytes && bundle.evidence.length > 0) {
    const dropped = bundle.evidence.pop();
    const origBytes = Buffer.byteLength(JSON.stringify(dropped), "utf8");
    bundle.limitations.push(
      `TRUNCATED_MAX_BYTES: dropped evidence '${dropped.source}' (${dropped.command}, original=${origBytes} bytes).`,
    );
    updateSizes();
  }

  // Priority 4: non-security relevant docs
  if (bundle.byteSize > maxBytes) {
    for (let i = bundle.relevantDocs.length - 1; i >= 0 && bundle.byteSize > maxBytes; i -= 1) {
      const doc = bundle.relevantDocs[i];
      if (doc.path === "docs/SECURITY.md") continue;
      if (doc.content && doc.content.length > 0) {
        const origBytes = Buffer.byteLength(doc.content, "utf8");
        doc.content = "";
        doc.truncated = true;
        bundle.limitations.push(
          `TRUNCATED_MAX_BYTES: omitted content of doc '${doc.path}' (original=${origBytes} bytes).`,
        );
        updateSizes();
      }
    }
  }

  // Priority 3: security doc
  if (bundle.byteSize > maxBytes) {
    for (const doc of bundle.relevantDocs) {
      if (doc.path !== "docs/SECURITY.md") continue;
      if (doc.content && doc.content.length > 0) {
        const origBytes = Buffer.byteLength(doc.content, "utf8");
        doc.content = "";
        doc.truncated = true;
        bundle.limitations.push(
          `TRUNCATED_MAX_BYTES: omitted content of security doc '${doc.path}' (original=${origBytes} bytes).`,
        );
        updateSizes();
      }
    }
  }

  // Priority 2: diff patches (trim largest patches first, keeping file metadata intact)
  if (bundle.byteSize > maxBytes) {
    const withPatch = bundle.files
      .filter((f) => typeof f.patch === "string" && f.patch.length > 0)
      .sort((a, b) => Buffer.byteLength(b.patch, "utf8") - Buffer.byteLength(a.patch, "utf8"));

    for (const fileEntry of withPatch) {
      if (bundle.byteSize <= maxBytes) break;
      const origBytes = Buffer.byteLength(fileEntry.patch, "utf8");
      const overBy = bundle.byteSize - maxBytes;
      if (origBytes <= overBy + 128) {
        delete fileEntry.patch;
        fileEntry.truncated = true;
        bundle.limitations.push(
          `TRUNCATED_MAX_BYTES: omitted patch for '${fileEntry.path}' (original=${origBytes} bytes).`,
        );
      } else {
        const keepBytes = Math.max(0, origBytes - overBy - 128);
        fileEntry.patch = `${Buffer.from(fileEntry.patch, "utf8").subarray(0, keepBytes).toString("utf8")}\n... [truncated]`;
        fileEntry.truncated = true;
        bundle.limitations.push(
          `TRUNCATED_MAX_BYTES: truncated patch for '${fileEntry.path}' (original=${origBytes} bytes, kept=${keepBytes} bytes).`,
        );
      }
      updateSizes();
    }
  }

  // Priority 1 (metadata & changeSummary) is never dropped; report honestly if minimal skeleton exceeds maxBytes.
  if (bundle.byteSize > maxBytes) {
    const marker = `TRUNCATED_MAX_BYTES: minimal metadata skeleton (${bundle.byteSize} bytes) still exceeds maxBytes (${maxBytes}).`;
    if (!bundle.limitations.includes(marker)) {
      bundle.limitations.push(marker);
      updateSizes();
    }
  }
}

export function validateReviewBundle(bundle) {
  const errors = [];
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    return { ok: false, errors: ["Review bundle must be a JSON object."] };
  }
  const required = [
    "schemaVersion",
    "reviewId",
    "createdAt",
    "contentHash",
    "diffSpec",
    "targetMode",
    "baseRef",
    "mergeBase",
    "headCommit",
    "repository",
    "maxBytes",
    "byteSize",
    "estimatedTokens",
    "estimatedTokensNote",
    "secretScan",
    "changeSummary",
    "files",
    "relevantDocs",
    "evidence",
    "reviewerContract",
    "limitations",
    "findings",
  ];
  const allowedTop = new Set(required);
  for (const k of required) {
    if (!(k in bundle)) errors.push(`Missing required property '${k}'.`);
  }
  for (const k of Object.keys(bundle)) {
    if (!allowedTop.has(k)) errors.push(`Unexpected top-level property '${k}'.`);
  }
  if (bundle.schemaVersion !== 1) errors.push(`schemaVersion must be 1 (got ${JSON.stringify(bundle.schemaVersion)}).`);
  if (typeof bundle.contentHash !== "string" || !/^[0-9a-f]{64}$/.test(bundle.contentHash)) {
    errors.push("contentHash must be a 64-character lowercase hex sha256 string.");
  }
  if (bundle.headCommit !== null && (typeof bundle.headCommit !== "string" || !/^[0-9a-f]{40}$/.test(bundle.headCommit))) {
    errors.push("headCommit must be a 40-char lowercase hex SHA or null.");
  }
  if (!["working-tree", "ref-to-working-tree", "three-dot"].includes(bundle.targetMode)) {
    errors.push(`Invalid targetMode '${bundle.targetMode}'.`);
  }
  if (!Number.isInteger(bundle.maxBytes) || bundle.maxBytes < 1) {
    errors.push("maxBytes must be an integer >= 1.");
  }
  if (!bundle.secretScan || !["gitleaks", "node-regex-fallback"].includes(bundle.secretScan.tool)) {
    errors.push("secretScan.tool must be 'gitleaks' or 'node-regex-fallback'.");
  }
  if (!Array.isArray(bundle.files)) errors.push("files must be an array.");
  if (!Array.isArray(bundle.relevantDocs)) errors.push("relevantDocs must be an array.");
  if (!Array.isArray(bundle.evidence)) errors.push("evidence must be an array.");
  if (!Array.isArray(bundle.limitations)) errors.push("limitations must be an array.");
  if (!Array.isArray(bundle.findings)) errors.push("findings must be an array.");
  return { ok: errors.length === 0, errors };
}

export function writeReviewBundleAtomic(root, outputRelPath, serializedJson) {
  const safe = checkSafePathInRoot(root, outputRelPath, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safe.ok) {
    return { ok: false, error: safe.error };
  }
  const dir = dirname(safe.fullPath);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.ske-review-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    writeFileSync(tmp, serializedJson, "utf8");
    renameSync(tmp, safe.fullPath);
    return { ok: true, fullPath: safe.fullPath, relPath: safe.relPath };
  } catch (err) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // best-effort cleanup
    }
    return { ok: false, error: err.message };
  }
}

export function buildReviewBundle(
  root,
  {
    diffSpec = null,
    maxBytes = DEFAULT_MAX_BYTES,
    evidencePaths = [],
    reviewId = null,
    failOnSecret = false,
  } = {},
) {
  const resolvedRoot = resolve(root);

  const parsedSpec = parseDiffSpec(diffSpec);
  if (!parsedSpec.ok) {
    return { ok: false, exitCode: 2, error: parsedSpec.error };
  }

  const maxCheck = validateMaxBytes(maxBytes);
  if (!maxCheck.ok) {
    return { ok: false, exitCode: 2, error: maxCheck.error };
  }

  const repo = inspectGitRepository(resolvedRoot);
  if (!repo.isGitRepo) {
    return { ok: false, exitCode: 2, error: `Not a git repository: ${resolvedRoot}` };
  }

  const limitations = [];
  let baseCommit = null;
  let headCommit = repo.headCommit;
  let mergeBase = null;
  let diffRangeArgs = [];
  let includeUntracked = false;

  if (parsedSpec.mode === "working-tree") {
    includeUntracked = true;
    if (repo.unborn) {
      baseCommit = EMPTY_TREE_SHA;
      headCommit = null;
      diffRangeArgs = ["--cached", EMPTY_TREE_SHA];
      limitations.push("Repository has no commits yet (unborn HEAD); diffing staged and untracked files against empty tree.");
    } else {
      baseCommit = repo.headCommit;
      headCommit = repo.headCommit;
      diffRangeArgs = [baseCommit];
    }
  } else if (parsedSpec.mode === "ref-to-working-tree") {
    includeUntracked = true;
    baseCommit = resolveCommitSha(resolvedRoot, parsedSpec.baseRef);
    if (!baseCommit) {
      return { ok: false, exitCode: 2, error: `Invalid or unknown git base ref '${parsedSpec.baseRef}'.` };
    }
    diffRangeArgs = [baseCommit];
  } else if (parsedSpec.mode === "three-dot") {
    baseCommit = resolveCommitSha(resolvedRoot, parsedSpec.baseRef);
    if (!baseCommit) {
      return { ok: false, exitCode: 2, error: `Invalid or unknown git base ref '${parsedSpec.baseRef}'.` };
    }
    headCommit = resolveCommitSha(resolvedRoot, parsedSpec.headRef);
    if (!headCommit) {
      return { ok: false, exitCode: 2, error: `Invalid or unknown git head ref '${parsedSpec.headRef}'.` };
    }
    const mbRes = runGit(resolvedRoot, ["merge-base", baseCommit, headCommit], { allowFail: true });
    if (!mbRes.ok || !FULL_SHA_RE.test(mbRes.stdout.trim())) {
      return {
        ok: false,
        exitCode: 2,
        error: `Could not compute merge-base between '${parsedSpec.baseRef}' and '${parsedSpec.headRef}'.`,
      };
    }
    mergeBase = mbRes.stdout.trim().toLowerCase();
    diffRangeArgs = [mergeBase, headCommit];
    if (repo.dirty) {
      limitations.push(
        "Working tree is dirty during three-dot diff; uncommitted local changes are not included in the base...head comparison.",
      );
    }
  }

  // Collect tracked diff entries and numstat
  const nameStatusRes = runGit(resolvedRoot, [
    "diff", "--no-ext-diff", "--no-textconv", "--name-status", "-z", "-M", ...diffRangeArgs, "--",
  ]);
  const numstatRes = runGit(resolvedRoot, [
    "diff", "--no-ext-diff", "--no-textconv", "--numstat", "-z", "-M", ...diffRangeArgs, "--",
  ]);
  const trackedEntries = parseNameStatusZ(nameStatusRes.stdout);
  const numstatMap = parseNumstatZ(numstatRes.stdout);

  // Collect untracked files for working-tree modes
  const untrackedPaths = [];
  if (includeUntracked) {
    const lsRes = runGit(resolvedRoot, ["ls-files", "--others", "--exclude-standard", "-z"]);
    for (const raw of lsRes.stdout.split("\0").filter(Boolean)) {
      const p = toPosix(raw);
      if (isInternalSkipPath(p)) continue;
      untrackedPaths.push(p);
    }
  }

  const gitleaksAvailable = detectGitleaks();
  let secretTool = gitleaksAvailable ? "gitleaks" : "node-regex-fallback";
  let secretFindingsTotal = 0;
  const blockedFiles = [];
  const files = [];

  if (!gitleaksAvailable) {
    limitations.push("gitleaks not installed; used node-regex-fallback secret scanner (fewer rules than gitleaks).");
  }

  const scanTextForSecrets = (relPath, text) => {
    const regexFindings = scanContentForSecrets(text, relPath);
    let totalCount = regexFindings.length;
    const rules = [...new Set(regexFindings.map((f) => f.rule))];

    if (gitleaksAvailable) {
      const glRes = scanPatchWithGitleaks(text);
      if (!glRes.ok) {
        if (secretTool === "gitleaks") {
          secretTool = "node-regex-fallback";
          limitations.push("gitleaks stdin scan unavailable; fell back to node-regex-fallback secret scanner.");
        }
      } else if (glRes.findings > 0 && totalCount === 0) {
        totalCount += glRes.findings;
        rules.push("gitleaks-match");
      }
    }
    return { count: totalCount, rules };
  };

  let totalInsertions = 0;
  let totalDeletions = 0;

  // Process tracked changes
  for (const entry of trackedEntries) {
    if (isInternalSkipPath(entry.path)) continue;
    const statInfo = numstatMap.get(entry.path) ?? { insertions: 0, deletions: 0, binary: false };
    const isSensitive = isSensitivePath(entry.path) || (entry.oldPath ? isSensitivePath(entry.oldPath) : false);

    if (isSensitive) {
      limitations.push(`Sensitive file excluded from review bundle: ${entry.path} (reason: sensitive-path).`);
      files.push({
        path: entry.path,
        ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
        status: entry.status,
        binary: Boolean(statInfo.binary),
        excludedReason: "sensitive-path",
      });
      continue;
    }

    if (statInfo.binary) {
      const fullLocal = join(resolvedRoot, entry.path);
      let meta = { sizeBytes: 0, sha256: null };
      if (parsedSpec.mode !== "three-dot" && entry.status !== "deleted" && existsSync(fullLocal)) {
        try {
          const st = lstatSync(fullLocal);
          if (st.isFile() && !st.isSymbolicLink()) {
            const buf = readFileSync(fullLocal);
            meta = { sizeBytes: buf.length, sha256: sha256Buffer(buf) };
          }
        } catch {
          // leave default meta
        }
      } else if (entry.status !== "deleted" && headCommit) {
        meta = readGitBlobMeta(resolvedRoot, `${headCommit}:${entry.path}`);
      } else if (entry.status === "deleted" && baseCommit && baseCommit !== EMPTY_TREE_SHA) {
        meta = readGitBlobMeta(resolvedRoot, `${baseCommit}:${entry.oldPath || entry.path}`);
      }
      limitations.push(
        `Binary file omitted from patch text: ${entry.path} (${meta.sizeBytes} bytes${meta.sha256 ? `, sha256=${meta.sha256.slice(0, 12)}` : ""}).`,
      );
      files.push({
        path: entry.path,
        ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
        status: entry.status,
        binary: true,
        sizeBytes: meta.sizeBytes,
        ...(meta.sha256 ? { sha256: meta.sha256 } : {}),
      });
      continue;
    }

    const patchArgs = [
      "diff", "--no-ext-diff", "--no-textconv", "-M", ...diffRangeArgs, "--",
      ...(entry.oldPath ? [entry.oldPath, entry.path] : [entry.path]),
    ];
    const patchRes = runGit(resolvedRoot, patchArgs, { allowFail: true });
    const patchText = patchRes.ok ? patchRes.stdout : "";

    totalInsertions += statInfo.insertions;
    totalDeletions += statInfo.deletions;

    const scanRes = scanTextForSecrets(entry.path, patchText);
    if (scanRes.count > 0) {
      secretFindingsTotal += scanRes.count;
      blockedFiles.push(entry.path);
      limitations.push(
        `Potential secret detected and omitted: ${entry.path} (rules: ${scanRes.rules.join(", ")}, count: ${scanRes.count}).`,
      );
      files.push({
        path: entry.path,
        ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
        status: entry.status,
        binary: false,
        insertions: statInfo.insertions,
        deletions: statInfo.deletions,
        excludedReason: "secret-detected",
      });
      continue;
    }

    files.push({
      path: entry.path,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
      status: entry.status,
      binary: false,
      insertions: statInfo.insertions,
      deletions: statInfo.deletions,
      patch: patchText,
    });
  }

  // Process untracked files
  for (const rel of untrackedPaths) {
    if (isSensitivePath(rel)) {
      limitations.push(`Sensitive file excluded from review bundle: ${rel} (reason: sensitive-path).`);
      files.push({
        path: rel,
        status: "untracked",
        binary: false,
        excludedReason: "sensitive-path",
      });
      continue;
    }

    const safe = assertSafeFileInRoot(resolvedRoot, rel, { mustExist: true, rejectSymlink: true });
    if (!safe.ok) {
      limitations.push(`Skipped unsafe untracked path: ${rel} (${safe.error}).`);
      continue;
    }

    const buf = readFileSync(safe.fullPath);
    if (isBufferBinary(buf)) {
      const sha256 = sha256Buffer(buf);
      limitations.push(
        `Binary file omitted from patch text: ${rel} (${buf.length} bytes, sha256=${sha256.slice(0, 12)}).`,
      );
      files.push({
        path: rel,
        status: "untracked",
        binary: true,
        sizeBytes: buf.length,
        sha256,
      });
      continue;
    }

    const text = buf.toString("utf8");
    const synthetic = buildSyntheticAddedPatch(rel, text);
    totalInsertions += synthetic.insertions;

    const scanRes = scanTextForSecrets(rel, text);
    if (scanRes.count > 0) {
      secretFindingsTotal += scanRes.count;
      blockedFiles.push(rel);
      limitations.push(
        `Potential secret detected and omitted: ${rel} (rules: ${scanRes.rules.join(", ")}, count: ${scanRes.count}).`,
      );
      files.push({
        path: rel,
        status: "untracked",
        binary: false,
        sizeBytes: buf.length,
        insertions: synthetic.insertions,
        deletions: 0,
        excludedReason: "secret-detected",
      });
      continue;
    }

    files.push({
      path: rel,
      status: "untracked",
      binary: false,
      sizeBytes: buf.length,
      insertions: synthetic.insertions,
      deletions: 0,
      patch: synthetic.patch,
    });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));

  if (failOnSecret && secretFindingsTotal > 0) {
    return {
      ok: false,
      exitCode: 1,
      error: `Secret scan failed closed: ${secretFindingsTotal} potential secret(s) detected in ${blockedFiles.length} file(s): ${blockedFiles.sort().join(", ")}. Raw secret values omitted.`,
      secretScan: {
        tool: secretTool,
        findings: secretFindingsTotal,
        blockedFiles: blockedFiles.sort(),
      },
      limitations,
    };
  }

  const changeSummary = {
    filesChanged: files.length,
    insertions: totalInsertions,
    deletions: totalDeletions,
    added: files.filter((f) => f.status === "added").length,
    modified: files.filter((f) => f.status === "modified").length,
    deleted: files.filter((f) => f.status === "deleted").length,
    renamed: files.filter((f) => f.status === "renamed").length,
    untracked: files.filter((f) => f.status === "untracked").length,
    binary: files.filter((f) => f.binary === true).length,
  };

  const changedPaths = files.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
  const relevantDocs = selectRelevantDocs(resolvedRoot, changedPaths, limitations);
  const evidence = collectEvidence(resolvedRoot, headCommit, evidencePaths, limitations);

  const bundle = {
    schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
    reviewId: typeof reviewId === "string" && reviewId.trim()
      ? reviewId.trim()
      : "review-000000000000-00000000",
    createdAt: new Date().toISOString(),
    contentHash: "0".repeat(64),
    diffSpec: parsedSpec.spec,
    targetMode: parsedSpec.mode,
    baseRef: parsedSpec.baseRef,
    mergeBase,
    headCommit,
    repository: {
      branch: repo.branch,
      dirty: repo.dirty,
      unborn: repo.unborn,
    },
    maxBytes: maxCheck.value,
    byteSize: 0,
    estimatedTokens: 0,
    estimatedTokensNote: "Approximate heuristic: Math.round(byteSize / 4); not an exact tokenizer count.",
    secretScan: {
      tool: secretTool,
      findings: secretFindingsTotal,
      blockedFiles: blockedFiles.sort(),
    },
    changeSummary,
    files,
    relevantDocs,
    evidence,
    reviewerContract: REVIEWER_CONTRACT,
    limitations,
    findings: [],
  };

  applyMaxBytesBudget(bundle, maxCheck.value);
  if (bundle.byteSize > AGENT_FRIENDLY_MAX_BYTES) {
    bundle.limitations.push(
      `LARGE_BUNDLE_WARNING: bundle size (${bundle.byteSize} bytes, ~${bundle.estimatedTokens} est. tokens) exceeds agent-friendly threshold (${AGENT_FRIENDLY_MAX_BYTES} bytes). Re-run with --max-bytes ${AGENT_FRIENDLY_MAX_BYTES} for lean context.`,
    );
  }
  bundle.contentHash = computeContentHash(bundle);
  if (!(typeof reviewId === "string" && reviewId.trim())) {
    bundle.reviewId = `review-${(headCommit || "unborn").slice(0, 12)}-${bundle.contentHash.slice(0, 8)}`;
  }

  // Refresh final byteSize/estimatedTokens (same-length strings preserve budget).
  bundle.byteSize = measureSerializedBytes(bundle);
  bundle.estimatedTokens = Math.round(bundle.byteSize / 4);
  bundle.byteSize = measureSerializedBytes(bundle);
  bundle.estimatedTokens = Math.round(bundle.byteSize / 4);

  const validation = validateReviewBundle(bundle);
  if (!validation.ok) {
    return {
      ok: false,
      exitCode: 1,
      error: `Generated review bundle failed schema validation: ${validation.errors.join("; ")}`,
    };
  }

  return {
    ok: true,
    exitCode: 0,
    bundle,
    json: JSON.stringify(bundle, null, 2),
  };
}

export function formatReviewSummary(bundle, outputPath = null) {
  const s = bundle.changeSummary;
  const hasTruncated =
    bundle.files.some((f) => f.truncated) ||
    bundle.relevantDocs.some((d) => d.truncated) ||
    bundle.limitations.some((l) => String(l).includes("TRUNCATED_MAX_BYTES"));
  const lines = [
    `review: ${bundle.reviewId} (${bundle.targetMode}: ${bundle.diffSpec})`,
    `  head: ${bundle.headCommit ?? "unborn"}  dirty: ${bundle.repository.dirty}  hash: ${bundle.contentHash.slice(0, 12)}`,
    `  changes: files=${s.filesChanged} (+${s.insertions}/-${s.deletions}) added=${s.added} modified=${s.modified} deleted=${s.deleted} renamed=${s.renamed} untracked=${s.untracked} binary=${s.binary}`,
    `  secret-scan: tool=${bundle.secretScan.tool} findings=${bundle.secretScan.findings}`,
    `  context: docs=${bundle.relevantDocs.length} evidence=${bundle.evidence.length} limitations=${bundle.limitations.length}`,
    `  size: ${bundle.byteSize} / ${bundle.maxBytes} bytes (~${bundle.estimatedTokens} tokens est.)${hasTruncated ? " [truncated]" : ""}`,
  ];
  if (bundle.byteSize > AGENT_FRIENDLY_MAX_BYTES) {
    lines.push(`  WARNING: bundle exceeds agent-friendly ${AGENT_FRIENDLY_MAX_BYTES} bytes (~${bundle.estimatedTokens} est. tokens). Consider --max-bytes ${AGENT_FRIENDLY_MAX_BYTES}.`);
  }
  if (outputPath) lines.push(`  output: ${outputPath}`);
  return lines.join("\n");
}
