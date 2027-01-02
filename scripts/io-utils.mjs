// Shared I/O utilities and core starter constants for SKE (Node >=18, ESM, zero deps).
// Extracted from scripts/init.mjs so internal modules do not pull in the full installer.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const VALID_TIERS = Object.freeze(["lite", "standard", "strict"]);
export const VALID_MODES = Object.freeze(["local", "team"]);
export const MANIFEST_REL = ".ske/state/managed-manifest.json";

export const TASK_PACKET_EXAMPLE_REL = "docs/project/task-packet.example.json";
export const ADR_STACK_TEMPLATE_REL = "docs/project/adr-stack-template.md";
export const DIAGRAM_TEMPLATE_REL = "docs/project/diagram-template.md";

export const BASE_PROJECT_FILES = Object.freeze([
  "AGENTS.md",
  "GEMINI.md",
  "VERIFY.md",
  ".handoff/STATE.md",
  "ske.config.json",
]);

export const STRICT_PROJECT_FILES = Object.freeze([
  ...BASE_PROJECT_FILES,
  ".handoff/DISCOVERY.md",
  ADR_STACK_TEMPLATE_REL,
  "docs/project/task-packet-template.md",
  TASK_PACKET_EXAMPLE_REL,
  DIAGRAM_TEMPLATE_REL,
]);

export const DEFAULT_OPERATOR_OWNED = Object.freeze([
  "ske.config.json",
  "AGENTS.local.md",
  "VERIFY.md",
  "opencode.json",
  ".claude/*",
  ".agents/*",
  "docs/project/agent-state.md",
  "docs/project/requirements.md",
  "docs/project/architecture.md",
  "docs/project/invariant-cheatsheet.md",
  "docs/project/code-ownership.md",
  "docs/project/decision-log.md",
  "docs/project/risk-register.md",
  "docs/project/threat-model.md",
  "docs/adr/*",
  ".handoff/*",
]);

export const OPERATOR_OWNED_STARTER_FILES = Object.freeze([
  ".handoff/DISCOVERY.md",
  ".handoff/PLAN.md",
  ".handoff/LOG.md",
  "AGENTS.local.md",
  "VERIFY.md",
  "ske.config.json",
]);

export function sha256Content(content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
  const isText = buf.includes(0) === false;
  const data = isText ? buf.toString("utf8").replace(/\r\n/g, "\n") : buf;
  return createHash("sha256").update(data).digest("hex");
}

export function getFileOwnership(rel) {
  const norm = String(rel).replace(/\\/g, "/");
  return OPERATOR_OWNED_STARTER_FILES.includes(norm) ? "operator-owned" : "ske-managed";
}

export function getRequiredProjectFiles(tierOrMode) {
  if (tierOrMode === "strict") {
    return [...STRICT_PROJECT_FILES];
  }
  return [...BASE_PROJECT_FILES];
}

export function computeExcludeEntries(tierOrMode, { includeClaudeMd = false } = {}) {
  const entries = [
    "AGENTS.md",
    "GEMINI.md",
    "VERIFY.md",
    "ske.config.json",
    ".handoff/",
    ".ske/",
  ];
  if (tierOrMode === "strict") {
    entries.push(ADR_STACK_TEMPLATE_REL);
    entries.push("docs/project/task-packet-template.md");
    entries.push(TASK_PACKET_EXAMPLE_REL);
    entries.push(DIAGRAM_TEMPLATE_REL);
  }
  if (includeClaudeMd) {
    entries.push("CLAUDE.md");
  }
  return entries;
}

export function writeFileAtomic(dest, content) {
  const dir = dirname(dest);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.ske-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try {
    if (Buffer.isBuffer(content)) {
      writeFileSync(tmp, content);
    } else {
      writeFileSync(tmp, content, "utf8");
    }
    renameSync(tmp, dest);
  } catch (err) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }
}
