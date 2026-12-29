// Adapter/Extension Contract v1 manifest loader and validator (zero dependencies, ESM).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SKE_PACKAGE_ROOT } from "../fs-safe.mjs";

export const ADAPTER_SCHEMA_REL = "docs/schemas/adapter-manifest.schema.json";
export const ADAPTER_MANIFESTS_DIR_REL = "scripts/adapters/manifests";

function loadAdapterSchema(root) {
  const localPath = join(root, ...ADAPTER_SCHEMA_REL.split("/"));
  const pkgPath = join(SKE_PACKAGE_ROOT, ...ADAPTER_SCHEMA_REL.split("/"));
  const schemaPath = existsSync(localPath) ? localPath : pkgPath;
  if (!existsSync(schemaPath)) return null;
  try {
    return JSON.parse(readFileSync(schemaPath, "utf8"));
  } catch {
    return null;
  }
}

function validateValue(value, schema, pathLabel, errors) {
  if (!schema || typeof schema !== "object") return;
  if ("const" in schema) {
    if (value !== schema.const) {
      errors.push(`${pathLabel} must be ${JSON.stringify(schema.const)} (got ${JSON.stringify(value)})`);
    }
    return;
  }
  if (Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value)) {
      errors.push(`${pathLabel} must be one of [${schema.enum.join(", ")}] (got ${JSON.stringify(value)})`);
    }
    return;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actualType = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const isInt = actualType === "number" && Number.isInteger(value);
    const typeOk = types.some((t) => (t === "integer" ? isInt : t === actualType));
    if (!typeOk) {
      errors.push(`${pathLabel} must be ${types.join("|")} (got ${actualType})`);
      return;
    }
  }
  if (typeof value === "string") {
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) {
      errors.push(`${pathLabel} must have length >= ${schema.minLength}`);
    }
    if (typeof schema.pattern === "string") {
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) {
        errors.push(`${pathLabel} must match pattern ${schema.pattern} (got ${JSON.stringify(value)})`);
      }
    }
  }
  if (typeof value === "number") {
    if (Number.isFinite(schema.minimum) && value < schema.minimum) {
      errors.push(`${pathLabel} must be >= ${schema.minimum} (got ${value})`);
    }
    if (Number.isFinite(schema.maximum) && value > schema.maximum) {
      errors.push(`${pathLabel} must be <= ${schema.maximum} (got ${value})`);
    }
  }
  if (Array.isArray(value)) {
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) {
      errors.push(`${pathLabel} must contain at least ${schema.minItems} item(s)`);
    }
    if (schema.items) {
      value.forEach((item, idx) => validateValue(item, schema.items, `${pathLabel}[${idx}]`, errors));
    }
    return;
  }
  if (value && typeof value === "object") {
    const props = schema.properties ?? {};
    for (const req of schema.required ?? []) {
      if (!(req in value)) {
        errors.push(`${pathLabel} missing required property '${req}'`);
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        validateValue(v, props[k], `${pathLabel}.${k}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${pathLabel} has unexpected property '${k}'`);
      }
    }
  }
}

export function validateAdapterManifest(manifest, root = SKE_PACKAGE_ROOT, label = "adapter-manifest") {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return [`${label} must be a JSON object`];
  }
  const schema = loadAdapterSchema(root);
  if (!schema) {
    return [`Missing adapter manifest schema: ${ADAPTER_SCHEMA_REL}`];
  }
  validateValue(manifest, schema, label, errors);
  return errors;
}

export function loadAdapterManifests(root = SKE_PACKAGE_ROOT) {
  const dir = join(root, ...ADAPTER_MANIFESTS_DIR_REL.split("/"));
  if (!existsSync(dir)) {
    return { ok: true, manifests: [], errors: [], dirMissing: true };
  }
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => e.name)
    .sort();

  const manifests = [];
  const errors = [];
  const seenIds = new Set();

  for (const name of entries) {
    const rel = `${ADAPTER_MANIFESTS_DIR_REL}/${name}`;
    const full = join(dir, name);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(full, "utf8"));
    } catch (err) {
      errors.push(`Invalid JSON in ${rel}: ${err.message}`);
      continue;
    }
    const validationErrors = validateAdapterManifest(parsed, root, rel);
    if (validationErrors.length > 0) {
      errors.push(...validationErrors);
      continue;
    }
    if (seenIds.has(parsed.id)) {
      errors.push(`Duplicate adapter manifest id '${parsed.id}' in ${rel}`);
      continue;
    }
    seenIds.add(parsed.id);
    manifests.push({ rel, manifest: parsed });
  }

  return { ok: errors.length === 0, manifests, errors, dirMissing: false };
}
