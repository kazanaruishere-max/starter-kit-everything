// Deterministic capability registry loader and validator (Node >=18, ESM, zero dependencies).
// Validates docs/registry/capabilities.json against docs/schemas/capability.schema.json contract
// and checks 1:1 coverage with canonical skills in .agents/skills/.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const SKILLS_ROOT = ".agents/skills";
export const REGISTRY_PATH = "docs/registry/capabilities.json";
export const SCHEMA_PATH = "docs/schemas/capability.schema.json";

export const CAPABILITY_CATEGORIES = [
  "research",
  "architecture",
  "development",
  "debugging",
  "testing",
  "security",
  "operations",
  "quality",
];

export const FILESYSTEM_PERMISSIONS = ["none", "read", "write"];
export const SHELL_PERMISSIONS = ["none", "read-only", "execute"];

const ALLOWED_KEYS = new Set([
  "id",
  "version",
  "category",
  "description",
  "inputs",
  "outputs",
  "permissions",
  "verification",
  "source",
]);

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const SOURCE_RE = /^\.agents\/skills\/[a-z0-9][a-z0-9-]*\/SKILL\.md$/;

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function validateStringArray(val, field, errors) {
  if (!Array.isArray(val) || val.length === 0) {
    errors.push(`'${field}' must be a non-empty array of strings`);
    return;
  }
  val.forEach((item, idx) => {
    if (!isNonEmptyString(item)) {
      errors.push(`'${field}[${idx}]' must be a non-empty string`);
    }
  });
}

function validatePermissions(perm, errors) {
  if (!perm || typeof perm !== "object" || Array.isArray(perm)) {
    errors.push("'permissions' must be an object");
    return;
  }
  for (const key of Object.keys(perm)) {
    if (key !== "filesystem" && key !== "shell") {
      errors.push(`'permissions' contains unexpected property '${key}'`);
    }
  }
  if (!FILESYSTEM_PERMISSIONS.includes(perm.filesystem)) {
    errors.push(`'permissions.filesystem' must be one of [${FILESYSTEM_PERMISSIONS.join(", ")}]`);
  }
  if (!SHELL_PERMISSIONS.includes(perm.shell)) {
    errors.push(`'permissions.shell' must be one of [${SHELL_PERMISSIONS.join(", ")}]`);
  }
}

function validateVerification(ver, errors) {
  if (!ver || typeof ver !== "object" || Array.isArray(ver)) {
    errors.push("'verification' must be an object");
    return;
  }
  for (const key of Object.keys(ver)) {
    if (key !== "required") {
      errors.push(`'verification' contains unexpected property '${key}'`);
    }
  }
  if (typeof ver.required !== "boolean") {
    errors.push("'verification.required' must be a boolean");
  }
}

export function validateCapability(entry) {
  const errors = [];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return { ok: false, errors: ["capability entry must be an object"] };
  }
  for (const key of ALLOWED_KEYS) {
    if (!(key in entry)) errors.push(`missing required field '${key}'`);
  }
  for (const key of Object.keys(entry)) {
    if (!ALLOWED_KEYS.has(key)) errors.push(`unexpected property '${key}'`);
  }
  if (!isNonEmptyString(entry.id) || !ID_RE.test(entry.id)) {
    errors.push("'id' must match ^[a-z0-9][a-z0-9-]*$");
  }
  if (!isNonEmptyString(entry.version) || !SEMVER_RE.test(entry.version)) {
    errors.push("'version' must be semver (MAJOR.MINOR.PATCH)");
  }
  if (!CAPABILITY_CATEGORIES.includes(entry.category)) {
    errors.push(`'category' must be one of [${CAPABILITY_CATEGORIES.join(", ")}]`);
  }
  if (!isNonEmptyString(entry.description)) {
    errors.push("'description' must be a non-empty string");
  }
  validateStringArray(entry.inputs, "inputs", errors);
  validateStringArray(entry.outputs, "outputs", errors);
  validatePermissions(entry.permissions, errors);
  validateVerification(entry.verification, errors);
  if (!isNonEmptyString(entry.source) || !SOURCE_RE.test(entry.source)) {
    errors.push("'source' must match ^.agents/skills/<id>/SKILL.md$");
  } else if (isNonEmptyString(entry.id) && entry.source !== `${SKILLS_ROOT}/${entry.id}/SKILL.md`) {
    errors.push(`'source' (${entry.source}) must match capability id '${entry.id}'`);
  }
  return { ok: errors.length === 0, errors };
}

export function listCanonicalSkills(root) {
  const base = join(root, SKILLS_ROOT);
  if (!existsSync(base)) return [];
  const names = [];
  for (const e of readdirSync(base, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    if (e.isDirectory() && existsSync(join(base, e.name, "SKILL.md"))) {
      names.push(e.name);
    }
  }
  return names.sort();
}

export function loadRegistry(root) {
  const errors = [];
  const manifestPath = join(root, REGISTRY_PATH);
  if (!existsSync(manifestPath)) {
    return { ok: false, capabilities: [], errors: [`missing registry manifest: ${REGISTRY_PATH}`] };
  }
  let doc;
  try {
    doc = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e) {
    return { ok: false, capabilities: [], errors: [`invalid JSON in ${REGISTRY_PATH}: ${e.message}`] };
  }
  if (!doc || !Array.isArray(doc.capabilities)) {
    return { ok: false, capabilities: [], errors: [`${REGISTRY_PATH} must contain a 'capabilities' array`] };
  }

  const seen = new Set();
  const capabilities = [];
  for (const [idx, entry] of doc.capabilities.entries()) {
    const check = validateCapability(entry);
    if (!check.ok) {
      errors.push(`entry[${idx}] (${entry?.id ?? "unknown"}): ${check.errors.join("; ")}`);
      continue;
    }
    if (seen.has(entry.id)) {
      errors.push(`duplicate capability id '${entry.id}'`);
      continue;
    }
    seen.add(entry.id);
    if (!existsSync(join(root, entry.source))) {
      errors.push(`capability '${entry.id}' points to missing source: ${entry.source}`);
    }
    capabilities.push(entry);
  }

  const canonicalSkills = listCanonicalSkills(root);
  for (const skill of canonicalSkills) {
    if (!seen.has(skill)) {
      errors.push(`orphan canonical skill not registered in ${REGISTRY_PATH}: ${SKILLS_ROOT}/${skill}/SKILL.md`);
    }
  }

  const sorted = [...capabilities].sort((a, b) => a.id.localeCompare(b.id));
  return { ok: errors.length === 0, capabilities: sorted, errors };
}

export function formatCapabilitiesTable(capabilities) {
  const header = ["ID", "CATEGORY", "FS", "SHELL", "VERIFY", "SOURCE"];
  const rows = capabilities.map((c) => [
    c.id,
    c.category,
    c.permissions.filesystem,
    c.permissions.shell,
    c.verification.required ? "required" : "optional",
    c.source,
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const fmt = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");
  return [fmt(header), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(fmt)].join("\n");
}
