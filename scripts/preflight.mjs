// SKE Wave 3A: Deterministic Pre-Flight Discovery validator (zero runtime deps, ESM).
// Parses .handoff/DISCOVERY.md (or custom --file) and enforces HIGH-impact blocking rules.

import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const DEFAULT_DISCOVERY_REL = ".handoff/DISCOVERY.md";
const TEMPLATE_HINT = "docs/project/discovery-template.md";

const VALID_IMPACTS = new Set(["HIGH", "MEDIUM", "LOW"]);
const VALID_STATUSES = new Set(["open", "answered", "accepted-default", "skipped"]);
const PLACEHOLDER_RE = /^(?:|[-—]+|tbd(?:-[a-z0-9_-]+)?|todo|<[^>]*>|\[[^\]]*\]|\?+)$/i;

function toPosix(p) {
  return p.split(sep).join("/");
}

function isPlaceholder(value) {
  return PLACEHOLDER_RE.test(String(value ?? "").trim());
}

function splitTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return null;
  const inner = trimmed.endsWith("|") ? trimmed.slice(1, -1) : trimmed.slice(1);
  return inner.split("|").map((cell) => cell.trim());
}

function isSeparatorRow(cells) {
  return cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function normalizeHeaderKey(raw) {
  const k = raw.toLowerCase().replace(/[`*_]/g, "").trim();
  if (k === "id") return "id";
  if (k === "impact" || k === "priority" || k === "severity") return "impact";
  if (k === "question" || k === "item") return "question";
  if (k === "default" || k === "explicit default") return "defaultValue";
  if (k === "status" || k === "state") return "status";
  if (k.startsWith("decision") || k.startsWith("answer")) return "decision";
  return null;
}

function stripHtmlComments(text) {
  return String(text ?? "").replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\r\n]/g, ""));
}

export function parseDiscoveryMarkdown(text) {
  const items = [];
  const lines = stripHtmlComments(text).split(/\r?\n/);
  let colMap = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cells = splitTableRow(line);
    if (!cells) {
      if (colMap !== null && /^#{1,6}\s/.test(line.trim())) colMap = null;
      continue;
    }

    if (isSeparatorRow(cells)) continue;

    const candidateMap = cells.map(normalizeHeaderKey);
    const hasCoreHeaders = candidateMap.includes("id") && candidateMap.includes("impact") && candidateMap.includes("status");
    if (hasCoreHeaders) {
      colMap = candidateMap;
      continue;
    }

    if (!colMap) continue;

    const record = {
      id: "",
      impact: "",
      question: "",
      defaultValue: "",
      status: "",
      decision: "",
      line: i + 1,
    };

    for (let c = 0; c < colMap.length && c < cells.length; c++) {
      const key = colMap[c];
      if (!key) continue;
      record[key] = cells[c];
    }

    const impactUpper = record.impact.replace(/[`*_]/g, "").trim().toUpperCase();
    if (!VALID_IMPACTS.has(impactUpper)) continue;

    items.push({
      id: record.id.replace(/[`*_]/g, "").trim(),
      impact: impactUpper,
      question: record.question.trim(),
      defaultValue: record.defaultValue.trim(),
      status: record.status.replace(/[`*_]/g, "").trim().toLowerCase(),
      decision: record.decision.trim(),
      line: record.line,
    });
  }

  return items;
}

function classifyItem(item) {
  const statusValid = VALID_STATUSES.has(item.status);
  const answerMissing = isPlaceholder(item.decision);

  if (item.impact === "HIGH") {
    if (item.status !== "answered") {
      return {
        blocking: true,
        reason: statusValid ? `status is '${item.status}' (must be 'answered')` : `invalid status '${item.status}' (must be 'answered')`,
      };
    }
    if (answerMissing) {
      return {
        blocking: true,
        reason: "decision/answer is empty or placeholder (TBD)",
      };
    }
    return { blocking: false, usesDefault: false, reason: null };
  }

  if (item.impact === "MEDIUM") {
    if (item.status === "open" || !statusValid) {
      return {
        blocking: false,
        usesDefault: true,
        reason: statusValid ? "status is 'open'" : `invalid status '${item.status}'`,
      };
    }
    if (item.status === "accepted-default") {
      return { blocking: false, usesDefault: true, reason: "accepted explicit default" };
    }
    return { blocking: false, usesDefault: false, reason: null };
  }

  // LOW impact never blocks and never triggers PASS_WITH_DEFAULTS warnings.
  return { blocking: false, usesDefault: false, reason: null };
}

function isWithinRoot(basePath, candidatePath) {
  const rel = relative(basePath, candidatePath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export function evaluatePreflight(root, { file = null, strict = false } = {}) {
  const resolvedRoot = resolve(root);
  const targetPath = file
    ? (isAbsolute(file) ? resolve(file) : resolve(resolvedRoot, file))
    : join(resolvedRoot, DEFAULT_DISCOVERY_REL);
  const relPath = toPosix(relative(resolvedRoot, targetPath) || targetPath);

  if (!isWithinRoot(resolvedRoot, targetPath)) {
    return {
      status: "BLOCKED",
      ok: false,
      exitCode: 1,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: 0, high: 0, medium: 0, low: 0, blocking: 0, openMedium: 0 },
      blockingItems: [],
      defaultItems: [],
      warnings: [
        `Discovery path '${relPath}' escapes repository root and was rejected.`,
      ],
      items: [],
    };
  }

  if (!existsSync(targetPath)) {
    return {
      status: "MISSING",
      ok: !strict,
      exitCode: strict ? 1 : 0,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: 0, high: 0, medium: 0, low: 0, blocking: 0, openMedium: 0 },
      blockingItems: [],
      defaultItems: [],
      warnings: [
        `Discovery file not found at '${relPath}'. Copy '${TEMPLATE_HINT}' to '${DEFAULT_DISCOVERY_REL}' and fill in HIGH-impact decisions.`,
      ],
      items: [],
    };
  }

  let lstat;
  let realRoot = resolvedRoot;
  let realTarget = targetPath;
  try {
    lstat = lstatSync(targetPath);
    realRoot = realpathSync(resolvedRoot);
    realTarget = realpathSync(targetPath);
  } catch {
    lstat = null;
  }
  if (!lstat || lstat.isSymbolicLink() || !isWithinRoot(realRoot, realTarget)) {
    return {
      status: "BLOCKED",
      ok: false,
      exitCode: 1,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: 0, high: 0, medium: 0, low: 0, blocking: 0, openMedium: 0 },
      blockingItems: [],
      defaultItems: [],
      warnings: [
        `Discovery path '${relPath}' resolves via symlink or outside repository root and was rejected.`,
      ],
      items: [],
    };
  }

  if (!statSync(targetPath).isFile()) {
    return {
      status: "MISSING",
      ok: !strict,
      exitCode: strict ? 1 : 0,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: 0, high: 0, medium: 0, low: 0, blocking: 0, openMedium: 0 },
      blockingItems: [],
      defaultItems: [],
      warnings: [
        `Discovery file not found at '${relPath}'. Copy '${TEMPLATE_HINT}' to '${DEFAULT_DISCOVERY_REL}' and fill in HIGH-impact decisions.`,
      ],
      items: [],
    };
  }

  const content = readFileSync(targetPath, "utf8");
  const items = parseDiscoveryMarkdown(content);

  const blockingItems = [];
  const defaultItems = [];
  const warnings = [];
  let high = 0;
  let medium = 0;
  let low = 0;
  let openMedium = 0;

  for (const item of items) {
    if (item.impact === "HIGH") high++;
    else if (item.impact === "MEDIUM") medium++;
    else if (item.impact === "LOW") low++;

    const check = classifyItem(item);
    if (check.blocking) {
      blockingItems.push({
        id: item.id,
        impact: item.impact,
        question: item.question,
        defaultValue: item.defaultValue,
        status: item.status,
        decision: item.decision,
        reason: check.reason,
        line: item.line,
      });
    } else if (item.impact === "MEDIUM" && (item.status === "open" || !VALID_STATUSES.has(item.status))) {
      openMedium++;
      defaultItems.push({
        id: item.id,
        impact: item.impact,
        question: item.question,
        defaultValue: item.defaultValue,
        status: item.status,
        decision: item.decision,
        reason: check.reason,
        line: item.line,
      });
    }
  }

  if (blockingItems.length > 0) {
    return {
      status: "BLOCKED",
      ok: false,
      exitCode: 1,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: items.length, high, medium, low, blocking: blockingItems.length, openMedium },
      blockingItems,
      defaultItems,
      warnings: [
        `${blockingItems.length} HIGH-impact question(s) must be answered before implementation.`,
      ],
      items,
    };
  }

  if (openMedium > 0) {
    warnings.push(
      `${openMedium} MEDIUM-impact question(s) still open; record the explicit default used in '${relPath}'.`,
    );
    return {
      status: "PASS_WITH_DEFAULTS",
      ok: true,
      exitCode: 0,
      strict,
      file: relPath,
      template: TEMPLATE_HINT,
      summary: { total: items.length, high, medium, low, blocking: 0, openMedium },
      blockingItems: [],
      defaultItems,
      warnings,
      items,
    };
  }

  return {
    status: "PASS",
    ok: true,
    exitCode: 0,
    strict,
    file: relPath,
    template: TEMPLATE_HINT,
    summary: { total: items.length, high, medium, low, blocking: 0, openMedium: 0 },
    blockingItems: [],
    defaultItems: [],
    warnings,
    items,
  };
}

export function formatPreflightReport(result) {
  const lines = [`preflight: ${result.status} (${result.file})`];
  if (result.status === "MISSING") {
    lines.push(`  hint: copy ${result.template} to ${DEFAULT_DISCOVERY_REL}`);
    if (result.strict) lines.push("  strict: missing discovery file fails gate (exit 1)");
    return lines.join("\n");
  }
  lines.push(
    `  items: total=${result.summary.total} high=${result.summary.high} medium=${result.summary.medium} low=${result.summary.low}`,
  );
  if (result.blockingItems.length > 0) {
    lines.push("  blocking HIGH questions:");
    for (const item of result.blockingItems) {
      lines.push(`    - [${item.id || "no-id"}] line ${item.line}: ${item.question} (${item.reason})`);
    }
  }
  if (result.defaultItems.length > 0) {
    lines.push("  open MEDIUM questions (record explicit default):");
    for (const item of result.defaultItems) {
      const def = item.defaultValue ? ` default="${item.defaultValue}"` : "";
      lines.push(`    - [${item.id || "no-id"}] line ${item.line}: ${item.question}${def}`);
    }
  }
  for (const w of result.warnings) {
    lines.push(`  warning: ${w}`);
  }
  return lines.join("\n");
}
