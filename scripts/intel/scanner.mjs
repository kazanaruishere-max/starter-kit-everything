// Deterministic repository scanner (no LLM, zero runtime dependencies).
// Emits verified/inferred ProjectFact entries with complete provenance.

import { readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { readPackageVersion } from "../fs-safe.mjs";
import { createFact } from "./facts.mjs";
import { detectLanguage, isTestFile, isTextFile } from "./files.mjs";
import { getAdapterForFile } from "./adapters/index.mjs";

const EXTRACTOR = `ske-intel-scanner@${readPackageVersion()}`;
export const SCANNER_EXTRACTOR = EXTRACTOR;

const KNOWN_FRAMEWORKS = new Set([
  "react", "next", "vue", "nuxt", "svelte", "angular", "astro",
  "express", "fastify", "koa", "hono", "nestjs", "@nestjs/core",
  "django", "flask", "fastapi", "pytest", "ruff", "pyright",
  "tailwindcss", "vite", "vitest", "jest", "playwright",
]);

const PYTHON_REQUIREMENTS_RE = /^requirements(?:-[A-Za-z0-9._-]+)?\.txt$/;
const MAX_REQUIREMENTS_BYTES = 256 * 1024;
const MAX_REQUIREMENTS_DEPTH = 3;
const PYTHON_FRAMEWORK_SIGNALS = new Set([
  "django", "flask", "fastapi", "pytest",
  "onnxruntime", "torch", "transformers", "pytesseract",
]);

const ENTRY_BASENAMES = new Set([
  "index", "main", "app", "server", "cli", "ske",
]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readSafeText(fullPath, relPosix) {
  const buf = readFileSync(fullPath);
  if (!isTextFile(relPosix, buf)) return null;
  return buf.toString("utf8").replace(/\r\n/g, "\n");
}

function makeProv(filePath, { commit, extractedAt }, symbol) {
  return {
    filePath,
    ...(symbol ? { symbol } : {}),
    ...(commit ? { commit } : {}),
    extractedAt,
    extractor: EXTRACTOR,
  };
}

const SCRIPT_PATH_RE = /(?:^|[\s"'`;&|])((?:\.\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:mjs|cjs|js|mts|cts|ts|tsx|jsx|astro|py|sh))(?=$|[\s"'`;&|])/g;

function extractPackageExports(value, out = new Set()) {
  if (typeof value === "string" && value.trim()) {
    const norm = value.trim().replace(/^\.\//, "");
    if (norm && !norm.includes("*")) out.add(norm);
    return out;
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) {
      extractPackageExports(v, out);
    }
  }
  return out;
}

function extractPackageScriptPaths(cmd) {
  const paths = new Set();
  const text = String(cmd ?? "");
  for (const m of text.matchAll(SCRIPT_PATH_RE)) {
    const candidate = m[1].replace(/^\.\//, "");
    if (!candidate || candidate.startsWith("node_modules/")) continue;
    paths.add(candidate);
  }
  return [...paths].sort(compareStrings);
}

function scanPackageJson(relPosix, text, meta) {
  const facts = [];
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return facts;
  }
  facts.push(createFact({
    type: "manifest",
    subject: relPosix,
    value: {
      ecosystem: "node",
      name: pkg.name ?? null,
      version: pkg.version ?? null,
      type: pkg.type ?? "commonjs",
      engines: pkg.engines ?? null,
    },
    provenance: makeProv(relPosix, meta),
    confidence: "verified",
  }));

  const scripts = pkg.scripts ?? {};
  const scriptRefsSeen = new Set();
  for (const [name, cmd] of Object.entries(scripts).sort(([a], [b]) => compareStrings(a, b))) {
    if (["test", "lint", "typecheck", "build", "check"].includes(name)) {
      facts.push(createFact({
        type: "test_runner",
        subject: `${relPosix}#scripts.${name}`,
        value: { command: `npm run ${name}`, script: String(cmd), kind: name },
        provenance: makeProv(relPosix, meta, `scripts.${name}`),
        confidence: "verified",
      }));
    }
    for (const refPath of extractPackageScriptPaths(cmd)) {
      if (scriptRefsSeen.has(refPath)) continue;
      scriptRefsSeen.add(refPath);
      facts.push(createFact({
        type: "entry_point",
        subject: `${relPosix}:script:${refPath}`,
        value: { path: refPath, scriptName: name, declaredBy: "package-script" },
        provenance: makeProv(relPosix, meta, `scripts.${name}`),
        confidence: "verified",
      }));
    }
  }

  for (const section of ["dependencies", "devDependencies"]) {
    const deps = pkg[section] ?? {};
    for (const [name, range] of Object.entries(deps).sort(([a], [b]) => compareStrings(a, b))) {
      facts.push(createFact({
        type: "dependency",
        subject: `${relPosix}:${section}:${name}`,
        value: { name, version: String(range), section, ecosystem: "node" },
        provenance: makeProv(relPosix, meta, `${section}.${name}`),
        confidence: "verified",
      }));
      if (KNOWN_FRAMEWORKS.has(name)) {
        facts.push(createFact({
          type: "framework",
          subject: `${relPosix}:${name}`,
          value: { name, version: String(range), ecosystem: "node" },
          provenance: makeProv(relPosix, meta, `${section}.${name}`),
          confidence: "verified",
        }));
      }
    }
  }

  if (typeof pkg.main === "string" && pkg.main) {
    facts.push(createFact({
      type: "entry_point",
      subject: `${relPosix}:main:${pkg.main}`,
      value: { path: pkg.main, declaredBy: "main" },
      provenance: makeProv(relPosix, meta, "main"),
      confidence: "verified",
    }));
  }
  if (typeof pkg.module === "string" && pkg.module) {
    facts.push(createFact({
      type: "entry_point",
      subject: `${relPosix}:module:${pkg.module}`,
      value: { path: pkg.module, declaredBy: "module" },
      provenance: makeProv(relPosix, meta, "module"),
      confidence: "verified",
    }));
  }
  if (pkg.exports !== undefined) {
    for (const expPath of [...extractPackageExports(pkg.exports)].sort(compareStrings)) {
      facts.push(createFact({
        type: "entry_point",
        subject: `${relPosix}:exports:${expPath}`,
        value: { path: expPath, declaredBy: "exports" },
        provenance: makeProv(relPosix, meta, "exports"),
        confidence: "verified",
      }));
    }
  }
  if (typeof pkg.bin === "string" && pkg.bin) {
    facts.push(createFact({
      type: "entry_point",
      subject: `${relPosix}:bin:${pkg.bin}`,
      value: { path: pkg.bin, declaredBy: "bin" },
      provenance: makeProv(relPosix, meta, "bin"),
      confidence: "verified",
    }));
  } else if (pkg.bin && typeof pkg.bin === "object") {
    for (const [binName, binPath] of Object.entries(pkg.bin).sort(([a], [b]) => compareStrings(a, b))) {
      facts.push(createFact({
        type: "entry_point",
        subject: `${relPosix}:bin:${binName}`,
        value: { path: String(binPath), name: binName, declaredBy: "bin" },
        provenance: makeProv(relPosix, meta, `bin.${binName}`),
        confidence: "verified",
      }));
    }
  }
  return facts;
}

function scanPyproject(relPosix, text, meta) {
  const facts = [];
  const nameMatch = text.match(/^\s*name\s*=\s*"([^"]+)"/m);
  const pyMatch = text.match(/^\s*requires-python\s*=\s*"([^"]+)"/m);
  facts.push(createFact({
    type: "manifest",
    subject: relPosix,
    value: {
      ecosystem: "python",
      name: nameMatch ? nameMatch[1] : null,
      requiresPython: pyMatch ? pyMatch[1] : null,
    },
    provenance: makeProv(relPosix, meta),
    confidence: "verified",
  }));

  const runners = [
    ["pytest", "uv run pytest -q", "test"],
    ["ruff", "uv run ruff check .", "lint"],
    ["pyright", "uv run pyright", "typecheck"],
  ];
  for (const [tool, command, kind] of runners) {
    if (new RegExp(`\\b${tool}\\b`).test(text)) {
      facts.push(createFact({
        type: "test_runner",
        subject: `${relPosix}:${tool}`,
        value: { command, tool, kind },
        provenance: makeProv(relPosix, meta, tool),
        confidence: "verified",
      }));
    }
  }
  for (const fw of ["django", "flask", "fastapi", "pytest"]) {
    if (new RegExp(`\\b${fw}\\b`, "i").test(text)) {
      facts.push(createFact({
        type: "framework",
        subject: `${relPosix}:${fw}`,
        value: { name: fw, ecosystem: "python" },
        provenance: makeProv(relPosix, meta, fw),
        confidence: "inferred",
      }));
    }
  }
  return facts;
}

function scanCargoToml(relPosix, text, meta) {
  const facts = [];
  const nameMatch = text.match(/^\s*name\s*=\s*"([^"]+)"/m);
  facts.push(createFact({
    type: "manifest",
    subject: relPosix,
    value: { ecosystem: "rust", name: nameMatch ? nameMatch[1] : null },
    provenance: makeProv(relPosix, meta),
    confidence: "verified",
  }));
  for (const [cmd, kind] of [["cargo test", "test"], ["cargo clippy -- -D warnings", "lint"], ["cargo fmt --check", "format"]]) {
    facts.push(createFact({
      type: "test_runner",
      subject: `${relPosix}:${kind}`,
      value: { command: cmd, kind },
      provenance: makeProv(relPosix, meta),
      confidence: "verified",
    }));
  }
  return facts;
}

function scanGoMod(relPosix, text, meta) {
  const facts = [];
  const modMatch = text.match(/^\s*module\s+(\S+)/m);
  facts.push(createFact({
    type: "manifest",
    subject: relPosix,
    value: { ecosystem: "go", module: modMatch ? modMatch[1] : null },
    provenance: makeProv(relPosix, meta),
    confidence: "verified",
  }));
  for (const [cmd, kind] of [["go test ./...", "test"], ["go vet ./...", "lint"]]) {
    facts.push(createFact({
      type: "test_runner",
      subject: `${relPosix}:${kind}`,
      value: { command: cmd, kind },
      provenance: makeProv(relPosix, meta),
      confidence: "verified",
    }));
  }
  return facts;
}

function scanRequirementsTxt(relPosix, fullPath, meta) {
  const facts = [];
  const depth = relPosix.split("/").length - 1;
  if (depth > MAX_REQUIREMENTS_DEPTH) return facts;
  let st;
  try {
    st = statSync(fullPath);
  } catch {
    return facts;
  }
  if (!st.isFile() || st.size > MAX_REQUIREMENTS_BYTES) return facts;

  const text = readSafeText(fullPath, relPosix);
  if (text == null) return facts;

  facts.push(createFact({
    type: "manifest",
    subject: relPosix,
    value: { ecosystem: "python", name: null },
    provenance: makeProv(relPosix, meta),
    confidence: "verified",
  }));

  const seen = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line || line.startsWith("-")) continue;
    const pkgRaw = line.split(/[\s<>=!~;@[]/, 1)[0];
    const pkg = pkgRaw.trim().toLowerCase().replaceAll("_", "-");
    if (!pkg || seen.has(pkg)) continue;
    seen.add(pkg);
    const versionMatch = line.match(/(==|>=|<=|~=|!=|>|<)\s*([^\s;,]+)/);
    const version = versionMatch ? `${versionMatch[1]}${versionMatch[2]}` : "*";
    facts.push(createFact({
      type: "dependency",
      subject: `${relPosix}:requirements:${pkg}`,
      value: { name: pkg, version, section: "requirements", ecosystem: "python" },
      provenance: makeProv(relPosix, meta, pkg),
      confidence: "verified",
    }));
    if (PYTHON_FRAMEWORK_SIGNALS.has(pkg)) {
      facts.push(createFact({
        type: "framework",
        subject: `${relPosix}:${pkg}`,
        value: { name: pkg, ecosystem: "python" },
        provenance: makeProv(relPosix, meta, pkg),
        confidence: "verified",
      }));
    }
    if (pkg === "pytest") {
      facts.push(createFact({
        type: "test_runner",
        subject: `${relPosix}:pytest`,
        value: { command: "uv run pytest -q", tool: "pytest", kind: "test" },
        provenance: makeProv(relPosix, meta, "pytest"),
        confidence: "inferred",
      }));
    }
  }
  return facts;
}

export function scanFile(root, relPosix, meta) {
  const facts = [];
  const fullPath = join(root, relPosix);
  const base = basename(relPosix);
  const lang = detectLanguage(relPosix);

  if (isTestFile(relPosix)) {
    facts.push(createFact({
      type: "test_file",
      subject: relPosix,
      value: { path: relPosix, language: lang },
      provenance: makeProv(relPosix, meta),
      confidence: "verified",
    }));
  }

  if (PYTHON_REQUIREMENTS_RE.test(base)) {
    return facts.concat(scanRequirementsTxt(relPosix, fullPath, meta));
  }

  const text = readSafeText(fullPath, relPosix);
  if (text == null) return facts;

  if (base === "package.json") return facts.concat(scanPackageJson(relPosix, text, meta));
  if (base === "pyproject.toml") return facts.concat(scanPyproject(relPosix, text, meta));
  if (base === "Cargo.toml") return facts.concat(scanCargoToml(relPosix, text, meta));
  if (base === "go.mod") return facts.concat(scanGoMod(relPosix, text, meta));

  const adapter = getAdapterForFile(relPosix);
  if (adapter.name !== "generic") {
    const stem = basename(relPosix, extname(relPosix)).toLowerCase();
    if (ENTRY_BASENAMES.has(stem) && !isTestFile(relPosix)) {
      facts.push(createFact({
        type: "entry_point",
        subject: `heuristic:${relPosix}`,
        value: { path: relPosix, declaredBy: "filename-heuristic" },
        provenance: makeProv(relPosix, meta),
        confidence: "inferred",
      }));
    }

    const { imports, systemImports = [], exports, internalFunctions } = adapter.extract(text, relPosix);
    for (const target of imports) {
      facts.push(createFact({
        type: "import",
        subject: `${relPosix}->${target}`,
        value: { from: relPosix, to: target, language: lang },
        provenance: makeProv(relPosix, meta, target),
        confidence: "verified",
      }));
    }

    if (exports.length > 0 || systemImports.length > 0) {
      facts.push(createFact({
        type: "module",
        subject: relPosix,
        value: {
          path: relPosix,
          language: lang,
          exports,
          ...(systemImports.length > 0 ? { systemImports } : {}),
        },
        provenance: makeProv(relPosix, meta),
        confidence: "verified",
      }));
    }

    for (const fnName of internalFunctions) {
      facts.push(createFact({
        type: "module",
        subject: `${relPosix}#${fnName}`,
        value: { path: relPosix, language: lang, symbol: fnName, kind: "function", visibility: "internal" },
        provenance: makeProv(relPosix, meta, fnName),
        confidence: "verified",
      }));
    }
  }
  return facts;
}

export function buildRepoSummaryFacts(indexFiles, meta) {
  const facts = [];
  if (meta.isRepo) {
    facts.push(createFact({
      type: "git_meta",
      subject: "head",
      value: { commit: meta.commit, branch: meta.branch },
      provenance: {
        ...(meta.commit ? { commit: meta.commit } : { filePath: "." }),
        extractedAt: meta.extractedAt,
        extractor: EXTRACTOR,
      },
      confidence: "verified",
    }));
  }

  const dirCounts = new Map();
  const langCounts = new Map();
  for (const [relPosix, entry] of Object.entries(indexFiles)) {
    const d = dirname(relPosix);
    const parts = d === "." ? ["."] : d.split("/").slice(0, 2);
    const bucket = parts[0] === "." ? "." : parts.join("/");
    dirCounts.set(bucket, (dirCounts.get(bucket) ?? 0) + 1);
    if (entry.language) {
      langCounts.set(entry.language, (langCounts.get(entry.language) ?? 0) + 1);
    }
  }

  for (const [dir, fileCount] of [...dirCounts.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    facts.push(createFact({
      type: "directory",
      subject: dir,
      value: { path: dir, fileCount },
      provenance: {
        filePath: dir,
        ...(meta.commit ? { commit: meta.commit } : {}),
        extractedAt: meta.extractedAt,
        extractor: EXTRACTOR,
      },
      confidence: "verified",
    }));
  }

  for (const [language, fileCount] of [...langCounts.entries()].sort(([a], [b]) => compareStrings(a, b))) {
    facts.push(createFact({
      type: "language",
      subject: language,
      value: { language, fileCount },
      provenance: {
        ...(meta.commit ? { commit: meta.commit } : { filePath: "." }),
        extractedAt: meta.extractedAt,
        extractor: EXTRACTOR,
      },
      confidence: "verified",
    }));
  }

  return facts;
}
