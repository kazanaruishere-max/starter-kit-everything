// Deterministic renderer for core-instructions.json -> AGENTS.md, GEMINI.md, CLAUDE.md.
// Zero external dependencies, ESM.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SKE_PACKAGE_ROOT } from "../fs-safe.mjs";
import { loadAdapterManifests } from "./manifest.mjs";

export const CORE_INSTRUCTIONS_REL = "templates/core-instructions.json";
export const GENERATION_MARKER_RE = /^<!--\s*ske-generated:\s*adapter=([^\s]+)\s+renderer=([^\s]+)\s+source=([^\s]+)\s+hash=([0-9a-f]{16})\s*-->\r?\n/;

function normalizeLf(text) {
  return String(text ?? "").replace(/\r\n/g, "\n");
}

function bodyHash(body) {
  return createHash("sha256").update(normalizeLf(body), "utf8").digest("hex").slice(0, 16);
}

export function wrapWithGenerationMarker(body, { adapterId, renderer, source = CORE_INSTRUCTIONS_REL }) {
  const cleanBody = `${normalizeLf(body).trimEnd()}\n`;
  const hash = bodyHash(cleanBody);
  const marker = `<!-- ske-generated: adapter=${adapterId} renderer=${renderer} source=${source} hash=${hash} -->`;
  return `${marker}\n${cleanBody}`;
}

export function inspectGeneratedFile(content) {
  const normalized = normalizeLf(content);
  const match = normalized.match(GENERATION_MARKER_RE);
  if (!match) {
    return { hasMarker: false, intact: false, adapterId: null, renderer: null, source: null, hash: null };
  }
  const [, adapterId, renderer, source, hash] = match;
  const body = normalized.slice(match[0].length);
  return {
    hasMarker: true,
    intact: bodyHash(body) === hash,
    adapterId,
    renderer,
    source,
    hash,
  };
}

export function loadCoreInstructions(root = SKE_PACKAGE_ROOT) {
  const full = join(root, ...CORE_INSTRUCTIONS_REL.split("/"));
  if (!existsSync(full)) {
    throw new Error(`Missing core instructions template: ${CORE_INSTRUCTIONS_REL} (expected at ${full})`);
  }
  return JSON.parse(readFileSync(full, "utf8"));
}

function renderAgentsCore(instr) {
  const lines = [
    `# ${instr.title}`,
    "",
    instr.subtitle,
    "",
    "## Reading Order & Grounding",
    ...instr.readingOrder.map((item, idx) => `${idx + 1}. ${item}`),
    "",
    ...instr.grounding.map((item) => `- ${item}`),
    "",
    "## Two-Way Brainstorming & Agent-Operated CLI",
    `- **${instr.twoWayBrainstorming.id} (Two-Way Brainstorming):** ${instr.twoWayBrainstorming.summary}`,
    `- **${instr.agentOperatedCli.id} (Agent-Operated CLI):** ${instr.agentOperatedCli.summary}`,
    "",
    "## Autonomy Boundaries",
    `- **Auto-run:** ${instr.autonomy.autoRun}`,
    `- **Human approval required:** ${instr.autonomy.humanApproval}`,
    "",
    "## Model Guidance (Non-Locking)",
    `- **Reasoning:** ${instr.modelRecommendations.reasoning}`,
    `- **Fast/efficient:** ${instr.modelRecommendations.fast}`,
    "",
    "## Core Rules",
    ...instr.rules.map((r) => `- ${r}`),
    "",
  ];
  return lines.join("\n");
}

function renderPointer(instr, key) {
  const ptr = instr.pointers?.[key];
  if (!ptr) {
    throw new Error(`Missing pointer section '${key}' in ${CORE_INSTRUCTIONS_REL}`);
  }
  const lines = [
    `# ${ptr.title}`,
    "",
    ptr.description,
    "",
    "Read in order:",
    ...ptr.steps.map((s, idx) => `${idx + 1}. ${s}`),
    "",
    ptr.rules,
    "",
  ];
  return lines.join("\n");
}

export const RENDERERS = Object.freeze({
  "agents-core": (instr) => renderAgentsCore(instr),
  "gemini-pointer": (instr) => renderPointer(instr, "gemini"),
  "claude-pointer": (instr) => renderPointer(instr, "claude"),
});

export function renderTarget(rendererName, instructions, { adapterId, source = CORE_INSTRUCTIONS_REL } = {}) {
  const fn = RENDERERS[rendererName];
  if (!fn) {
    throw new Error(`Unknown adapter renderer '${rendererName}'`);
  }
  const body = fn(instructions);
  return wrapWithGenerationMarker(body, { adapterId, renderer: rendererName, source });
}

export function renderAllAdapterTargets(root = SKE_PACKAGE_ROOT) {
  const loaded = loadAdapterManifests(root);
  if (!loaded.ok) {
    return { ok: false, targets: [], errors: loaded.errors, dirMissing: loaded.dirMissing };
  }
  if (loaded.dirMissing) {
    return { ok: true, targets: [], errors: [], dirMissing: true };
  }
  const instrPath = join(root, ...CORE_INSTRUCTIONS_REL.split("/"));
  if (!existsSync(instrPath)) {
    return { ok: false, targets: [], errors: [`Missing core instructions template: ${CORE_INSTRUCTIONS_REL}`], dirMissing: false };
  }
  let instructions;
  try {
    instructions = JSON.parse(readFileSync(instrPath, "utf8"));
  } catch (err) {
    return { ok: false, targets: [], errors: [`Invalid JSON in ${CORE_INSTRUCTIONS_REL}: ${err.message}`], dirMissing: false };
  }

  const targets = [];
  for (const { manifest } of loaded.manifests) {
    for (const tf of manifest.targetFiles) {
      if (!RENDERERS[tf.renderer]) continue;
      const content = renderTarget(tf.renderer, instructions, {
        adapterId: manifest.id,
        source: tf.templateRef,
      });
      const lineCount = content.trimEnd().split(/\r?\n/).length;
      targets.push({
        adapterId: manifest.id,
        kind: manifest.kind,
        path: tf.path,
        role: tf.role,
        renderer: tf.renderer,
        templateRef: tf.templateRef,
        maxLines: tf.maxLines,
        excludeInLocalMode: manifest.lifecycle.excludeInLocalMode,
        content,
        lineCount,
      });
    }
  }
  return { ok: true, targets, errors: [], dirMissing: false };
}

export function hasManualEdit(existingContent, renderedContent) {
  if (normalizeLf(existingContent) === normalizeLf(renderedContent)) {
    return false;
  }
  const info = inspectGeneratedFile(existingContent);
  // Safe to overwrite only if it carries a valid, unmodified generation marker.
  return !(info.hasMarker && info.intact);
}
