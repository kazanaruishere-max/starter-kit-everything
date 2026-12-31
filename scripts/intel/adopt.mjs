// Non-destructive brownfield adoption audit (Node >=18, ESM, zero runtime dependencies).
// Read-only against production repo files; only writes local intelligence cache under .ske/.

import { closeSync, existsSync, lstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { loadProjectProfileCatalog } from "../extensions.mjs";
import { checkSafePathInRoot, SKE_PACKAGE_ROOT, toPosix } from "../fs-safe.mjs";
import { getRoboticsNativeTools, isRoboticsDomain, ROBOTICS_DOMAIN_PROFILE } from "./robotics.mjs";
import { SKIP_DIRS } from "./files.mjs";
import { readSnapshot, scanProject } from "./store.mjs";

const MAX_MANIFEST_READ_BYTES = 64 * 1024;
const MAX_LOCKFILE_READ_BYTES = 1024 * 1024;
const MAX_ADOPT_SCAN_DEPTH = 3;

const LOCKFILE_NAMES = new Set([
  "uv.lock",
  "poetry.lock",
  "Cargo.lock",
  "package-lock.json",
]);

const ADOPT_SKIP_DIRS = new Set([
  ...SKIP_DIRS,
  ".opencode",
  "venv",
  "data",
]);

const EXTRA_MANIFEST_RE = /^(?:requirements(?:-[A-Za-z0-9._-]+)?\.txt|uv\.lock|poetry\.lock|CMakeLists\.txt)$/;
const AI_SCAN_MANIFEST_RE = /^(?:package\.json|pyproject\.toml|requirements(?:-[A-Za-z0-9._-]+)?\.txt|uv\.lock|poetry\.lock|Cargo\.toml|go\.mod)$/;

const RUNTIME_ECOSYSTEM_BY_LANG = Object.freeze({
  javascript: "node",
  typescript: "node",
  astro: "node",
  node: "node",
  python: "python",
  rust: "rust",
  go: "go",
  c: "cpp",
  cpp: "cpp",
  cmake: "cpp",
  java: "jvm",
  kotlin: "jvm",
  csharp: "dotnet",
  ruby: "ruby",
  php: "php",
});

const WEB_SIGNALS = new Set(["react", "next", "vue", "nuxt", "svelte", "angular", "astro", "vite", "tailwindcss"]);
const MOBILE_SIGNALS = new Set(["react-native", "expo", "flutter", "capacitor", "@capacitor/core"]);
const BACKEND_API_SIGNALS = new Set([
  "express", "fastify", "koa", "hono", "nestjs", "@nestjs/core",
  "django", "flask", "fastapi", "gin", "axum", "actix-web",
]);
const SAAS_DATA_SIGNALS = new Set([
  "prisma", "@prisma/client", "drizzle-orm", "sqlalchemy", "sequelize",
  "typeorm", "stripe", "better-auth", "@supabase/supabase-js",
]);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isSkippedRelPath(relPath) {
  return toPosix(relPath).split("/").some((part) => ADOPT_SKIP_DIRS.has(part));
}

function readFileHeadSafe(root, relPath, maxBytes = MAX_MANIFEST_READ_BYTES) {
  const safe = checkSafePathInRoot(root, relPath, {
    allowAbsoluteInside: false,
    mustExist: true,
    rejectSymlink: true,
  });
  if (!safe.ok) return null;
  let fd;
  try {
    const st = statSync(safe.fullPath);
    if (!st.isFile()) return null;
    const len = Math.min(st.size, maxBytes);
    if (len <= 0) return "";
    fd = openSync(safe.fullPath, "r");
    const buf = Buffer.alloc(len);
    const bytesRead = readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore close error */ }
    }
  }
}

// List regular non-symlink files at root and up to depth 3, skipping ignored/data/symlink directories.
function listBoundedManifestPaths(absRoot, regex, maxDepth = MAX_ADOPT_SCAN_DEPTH) {
  const found = [];
  let topEntries;
  try {
    topEntries = readdirSync(absRoot, { withFileTypes: true });
  } catch {
    return found;
  }
  const inspectDir = (dirAbs, prefixRel, depth) => {
    let entries;
    try {
      entries = prefixRel ? readdirSync(dirAbs, { withFileTypes: true }) : topEntries;
    } catch {
      return;
    }
    for (const entry of entries) {
      if (ADOPT_SKIP_DIRS.has(entry.name)) continue;
      const fullPath = join(dirAbs, entry.name);
      const relPath = prefixRel ? `${prefixRel}/${entry.name}` : entry.name;
      let lst;
      try {
        lst = lstatSync(fullPath);
      } catch {
        continue;
      }
      if (lst.isSymbolicLink()) continue;
      if (lst.isFile() && regex.test(entry.name)) {
        found.push(relPath);
      } else if (depth < maxDepth && lst.isDirectory()) {
        inspectDir(fullPath, relPath, depth + 1);
      }
    }
  };
  inspectDir(absRoot, "", 0);
  return found.sort(compareStrings);
}

function classifyExtraManifestEcosystem(fileName) {
  if (fileName === "CMakeLists.txt") return "cmake";
  return "python";
}

function normalizePkgToken(raw) {
  return String(raw ?? "").trim().toLowerCase().replaceAll("_", "-");
}

function matchAiLlmSignal(rawPkg) {
  const pkg = normalizePkgToken(rawPkg);
  if (!pkg) return null;
  if (pkg === "openai") return "openai";
  if (pkg === "anthropic") return "anthropic";
  if (pkg === "@google/genai") return "@google/genai";
  if (pkg === "langchain" || pkg.startsWith("langchain-")) return "langchain";
  if (pkg === "langgraph" || pkg.startsWith("langgraph-")) return "langgraph";
  if (pkg === "llama-index" || pkg.startsWith("llama-index-")) return "llama-index";
  if (pkg === "mcp") return "mcp";
  if (pkg === "@modelcontextprotocol/sdk") return "@modelcontextprotocol/sdk";
  return null;
}

function extractDepsFromManifestText(fileName, text) {
  const deps = new Set();
  if (!text) return deps;

  if (fileName === "package.json") {
    try {
      const parsed = JSON.parse(text);
      for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        const obj = parsed?.[section];
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
        for (const name of Object.keys(obj)) {
          deps.add(name.trim().toLowerCase());
        }
      }
    } catch {
      // Ignore malformed package.json during advisory scan.
    }
    return deps;
  }

  if (fileName.startsWith("requirements") && fileName.endsWith(".txt")) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, "").trim();
      if (!line || line.startsWith("-")) continue;
      const pkg = line.split(/[\s<>=!~;@[]/, 1)[0];
      if (pkg) deps.add(normalizePkgToken(pkg));
    }
    return deps;
  }

  if (fileName === "uv.lock" || fileName === "poetry.lock") {
    for (const m of text.matchAll(/^\s*name\s*=\s*["']([^"']+)["']/gm)) {
      deps.add(normalizePkgToken(m[1]));
    }
    return deps;
  }

  if (fileName === "pyproject.toml") {
    const uncommented = text.split(/\r?\n/).map((line) => line.replace(/#.*$/, "")).join("\n");
    for (const m of uncommented.matchAll(/["']([@A-Za-z0-9][A-Za-z0-9._/-]*)(?:\[[^\]]*\])?(?:[<>=!~;\s][^"']*)?["']/g)) {
      deps.add(normalizePkgToken(m[1]));
    }
    for (const m of uncommented.matchAll(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/gm)) {
      deps.add(normalizePkgToken(m[1]));
    }
    return deps;
  }

  if (fileName === "Cargo.toml") {
    const uncommented = text.split(/\r?\n/).map((line) => line.replace(/#.*$/, "")).join("\n");
    for (const m of uncommented.matchAll(/^\s*([A-Za-z0-9][A-Za-z0-9_-]*)\s*=/gm)) {
      deps.add(normalizePkgToken(m[1]));
    }
    return deps;
  }

  if (fileName === "go.mod") {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/\/\/.*$/, "").trim();
      if (!line) continue;
      const m = line.match(/^(?:require\s+)?([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+)\s+v\S+/);
      if (m) {
        const mod = m[1].toLowerCase();
        deps.add(mod);
        deps.add(mod.split("/").pop());
      }
    }
    return deps;
  }

  return deps;
}

function matchMlInferenceSignal(rawPkg) {
  const pkg = normalizePkgToken(rawPkg);
  if (!pkg) return null;
  if (pkg === "onnxruntime" || pkg.startsWith("onnxruntime-")) return "onnxruntime";
  if (pkg === "torch" || pkg === "pytorch") return "torch";
  if (pkg === "transformers") return "transformers";
  if (pkg === "tesseract.js") return "tesseract.js";
  if (pkg === "pytesseract") return "pytesseract";
  return null;
}

function scanManifestSignals(absRoot, knownFiles = []) {
  const llmSignalHits = new Set();
  const llmSignalSources = new Set();
  const mlSignalHits = new Set();
  const mlSignalSources = new Set();
  const allDeps = new Set();
  const manifestPaths = listBoundedManifestPaths(absRoot, AI_SCAN_MANIFEST_RE);

  for (const relPath of manifestPaths) {
    const fileName = basename(relPath);
    const readCap = LOCKFILE_NAMES.has(fileName) ? MAX_LOCKFILE_READ_BYTES : MAX_MANIFEST_READ_BYTES;
    const text = readFileHeadSafe(absRoot, relPath, readCap);
    if (text === null) continue;
    const deps = extractDepsFromManifestText(fileName, text);
    let llmHit = false;
    let mlHit = false;
    for (const dep of deps) {
      allDeps.add(dep);
      const llmSignal = matchAiLlmSignal(dep);
      if (llmSignal) {
        llmSignalHits.add(llmSignal);
        llmHit = true;
      }
      const mlSignal = matchMlInferenceSignal(dep);
      if (mlSignal) {
        mlSignalHits.add(mlSignal);
        mlHit = true;
      }
    }
    if (llmHit) llmSignalSources.add(relPath);
    if (mlHit) mlSignalSources.add(relPath);
  }

  // Detect tracked/indexed .onnx artifacts without walking large data directories.
  const onnxFiles = [];
  for (const rel of knownFiles) {
    if (rel.toLowerCase().endsWith(".onnx")) {
      onnxFiles.push(rel);
      mlSignalHits.add(".onnx");
      mlSignalSources.add(rel);
    }
  }

  const allSignals = [...new Set([...llmSignalHits, ...mlSignalHits])].sort(compareStrings);
  const allSources = [...new Set([...llmSignalSources, ...mlSignalSources])].sort(compareStrings);
  const hasLlm = llmSignalHits.size > 0;
  const hasMl = mlSignalHits.size > 0;

  const notes = [];
  if (hasLlm) {
    notes.push(
      "LLM/Agent SDK: treat external, user, and retrieved text as untrusted data (prompt injection defense).",
      "LLM/Agent SDK: add deterministic evals/regression fixtures before changing prompts or models.",
      "LLM/Agent SDK: set explicit token, rate, and budget limits on API calls.",
      "LLM/Agent SDK: keep provider API keys in environment variables only (verify with `ske secret-scan`).",
    );
  }
  if (hasMl) {
    notes.push(
      "Local ML/ONNX/OCR: version model artifacts and checksums cleanly outside source control or via LFS/registry.",
      "Local ML/ONNX/OCR: enforce deterministic inference checks and confidence/threshold gates.",
      "Local ML/ONNX/OCR: validate input shapes/types and track inference latency budgets.",
    );
  }

  const categories = [
    ...(hasLlm ? ["llm-sdk"] : []),
    ...(hasMl ? ["ml-onnx-ocr"] : []),
  ];

  const aiLlmAdvisory = allSignals.length > 0
    ? {
        detected: true,
        categories,
        signals: allSignals,
        llmSignals: [...llmSignalHits].sort(compareStrings),
        mlSignals: [...mlSignalHits].sort(compareStrings),
        ...(onnxFiles.length > 0 ? { onnxArtifacts: onnxFiles.sort(compareStrings) } : {}),
        sources: allSources,
        notes,
      }
    : null;

  return { aiLlmAdvisory, allDeps };
}

function loadValidProjectProfileIds() {
  const catalog = loadProjectProfileCatalog(SKE_PACKAGE_ROOT);
  if (!catalog.ok) return new Set();
  return new Set(catalog.profiles.map((p) => p.id).filter((id) => typeof id === "string" && id.trim()));
}

function buildSuggestedProfiles(summary, allDeps, validProfileIds, aiLlmAdvisory = null) {
  if (validProfileIds.size === 0) return [];
  const suggestions = new Map();
  const add = (id, reason) => {
    if (validProfileIds.has(id) && !suggestions.has(id)) {
      suggestions.set(id, { id, reason });
    }
  };

  const runtimeEcosystems = new Set();
  for (const lang of summary.stack.languages) {
    const eco = RUNTIME_ECOSYSTEM_BY_LANG[lang.name];
    if (eco) runtimeEcosystems.add(eco);
  }
  for (const m of summary.manifests) {
    const eco = RUNTIME_ECOSYSTEM_BY_LANG[m.ecosystem];
    if (eco) runtimeEcosystems.add(eco);
  }
  if (runtimeEcosystems.size >= 2) {
    const list = [...runtimeEcosystems].sort(compareStrings).join(", ");
    add("high-assurance-polyglot", `Multiple runtime ecosystems detected (${list}).`);
  }

  const combinedTokens = new Set([
    ...summary.stack.frameworks.map((f) => f.toLowerCase()),
    ...allDeps,
  ]);
  const hasAny = (set) => [...set].some((token) => combinedTokens.has(token));

  if (hasAny(WEB_SIGNALS)) {
    add("web-app", "Web frontend framework/tooling detected in manifests.");
  }
  if (hasAny(MOBILE_SIGNALS)) {
    add("mobile-app", "Mobile framework dependency detected in manifests.");
  }
  if (hasAny(BACKEND_API_SIGNALS)) {
    add("backend-api", "Backend API framework dependency detected in manifests.");
  }
  if (hasAny(SAAS_DATA_SIGNALS)) {
    add("saas-data-backend", "ORM, billing, auth, or SaaS backend dependency detected in manifests.");
  }
  if (combinedTokens.has("better-auth")) {
    add("auth-better-auth", "`better-auth` dependency detected in manifests.");
  }
  if (aiLlmAdvisory?.detected) {
    add("ai-agent-app", `AI/LLM/MCP/ML signal(s) detected (${aiLlmAdvisory.signals.join(", ")}).`);
  }

  return [...suggestions.values()].sort((a, b) => compareStrings(a.id, b.id));
}

function detectCiWorkflows(root) {
  const wfDir = join(root, ".github", "workflows");
  if (!existsSync(wfDir)) return [];
  try {
    return readdirSync(wfDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(ya?ml)$/i.test(e.name))
      .map((e) => `.github/workflows/${e.name}`)
      .sort(compareStrings);
  } catch {
    return [];
  }
}

function buildRecommendations(checks, summary, robotics, aiLlmAdvisory) {
  const recs = [];
  if (!checks.agentsMd) {
    recs.push("Add AGENTS.md with concise repo conventions, mandatory reading order, and verification rules.");
  }
  if (!checks.claudeMd) {
    recs.push("Add a thin CLAUDE.md adapter pointing to AGENTS.md for Claude Code compatibility.");
  }
  if (!checks.verifyMd) {
    recs.push("Add VERIFY.md listing exact build, lint, typecheck, and test commands.");
  }
  if (!checks.ciWorkflow) {
    recs.push("Add a CI workflow under .github/workflows/ to run verification commands on every PR.");
  }
  if (summary.testRunners.length === 0 && !robotics.active) {
    recs.push("No test runner detected from manifests; document or configure a deterministic test command.");
  }
  if (summary.manifests.length === 0 && !robotics.active) {
    recs.push("No supported manifest detected (package.json, pyproject.toml, requirements.txt, uv.lock, poetry.lock, Cargo.toml, go.mod, CMakeLists.txt); confirm repository root.");
  }
  if (aiLlmAdvisory?.detected) {
    const hasLlm = Array.isArray(aiLlmAdvisory.llmSignals) && aiLlmAdvisory.llmSignals.length > 0;
    const hasMl = Array.isArray(aiLlmAdvisory.mlSignals) && aiLlmAdvisory.mlSignals.length > 0;
    if (hasLlm && hasMl) {
      recs.push(
        `AI/LLM & local ML/ONNX/OCR stack detected (${aiLlmAdvisory.signals.join(", ")}): apply prompt-injection/eval/API budget controls for LLM SDKs, plus model artifact versioning, deterministic confidence gates, and latency checks for local inference.`,
      );
    } else if (hasMl) {
      recs.push(
        `Local ML/ONNX/OCR stack detected (${aiLlmAdvisory.mlSignals.join(", ")}): version model artifacts, enforce deterministic confidence/threshold gates, and validate input shapes/latency.`,
      );
    } else {
      recs.push(
        `AI/LLM stack detected (${aiLlmAdvisory.signals.join(", ")}): apply prompt-injection defenses, deterministic evals, API cost/rate limits, and secret hygiene (\`ske secret-scan\`).`,
      );
    }
  }
  if (robotics.active) {
    const hasPython = summary.stack.languages.some((l) => l.name === "python")
      || summary.manifests.some((m) => m.ecosystem === "python");
    const tools = getRoboticsNativeTools({ hasPython });
    recs.push(
      `Robotics/ROS 2 domain detected: verify with ${tools.map((t) => `\`${t.command}\``).join(", ")}.`,
    );
  }
  if (recs.length === 0) {
    recs.push("Baseline governance files and manifests are present. Run `node scripts/ske.mjs impact` before changes and use task packets with `ske guard`.");
  }
  return recs;
}

export function adoptProject(root, { domainProfile = null, persist = false } = {}) {
  const absRoot = resolve(root);
  const shouldPersist = Boolean(persist);
  const scanResult = scanProject(absRoot, { persist: shouldPersist });
  const snapshot = shouldPersist ? readSnapshot(absRoot) : scanResult.snapshot;
  const facts = snapshot?.facts ?? [];
  const project = scanResult.project;
  const knownFiles = Object.keys(snapshot?.index?.files ?? {}).filter((rel) => !isSkippedRelPath(rel));
  const robotics = isRoboticsDomain(absRoot, { files: knownFiles, domainProfile });

  const languages = Object.entries(project.languages ?? {})
    .sort(([a], [b]) => compareStrings(a, b))
    .map(([name, fileCount]) => ({ name, fileCount }));

  const frameworks = [...new Set(
    facts
      .filter((f) => f.type === "framework" && typeof f.value?.name === "string")
      .map((f) => f.value.name),
  )].sort(compareStrings);

  const manifests = facts
    .filter((f) => f.type === "manifest" && !isSkippedRelPath(f.provenance?.filePath ?? f.id))
    .map((f) => ({
      path: f.provenance?.filePath ?? f.id,
      ecosystem: f.value?.ecosystem ?? "unknown",
      name: f.value?.name ?? f.value?.module ?? null,
    }));

  const seenManifestPaths = new Set(manifests.map((m) => toPosix(m.path)));
  for (const relPath of listBoundedManifestPaths(absRoot, EXTRA_MANIFEST_RE)) {
    const norm = toPosix(relPath);
    if (seenManifestPaths.has(norm)) continue;
    seenManifestPaths.add(norm);
    manifests.push({
      path: norm,
      ecosystem: classifyExtraManifestEcosystem(basename(norm)),
      name: null,
    });
  }
  manifests.sort((a, b) => compareStrings(a.path, b.path));

  const { aiLlmAdvisory, allDeps } = scanManifestSignals(absRoot, knownFiles);

  const testRunners = facts
    .filter((f) => f.type === "test_runner")
    .map((f) => ({
      command: f.value?.command ?? "",
      kind: f.value?.kind ?? "test",
      source: f.provenance?.filePath ?? f.id,
    }))
    .sort((a, b) => compareStrings(a.command, b.command));

  const entryPoints = [...new Set(
    facts
      .filter((f) => f.type === "entry_point")
      .map((f) => f.value?.path ?? f.provenance?.filePath ?? "")
      .filter(Boolean),
  )].sort(compareStrings);

  const testFileCount = facts.filter((f) => f.type === "test_file").length;

  const ciWorkflows = detectCiWorkflows(absRoot);
  const checks = {
    agentsMd: existsSync(join(absRoot, "AGENTS.md")),
    claudeMd: existsSync(join(absRoot, "CLAUDE.md")),
    verifyMd: existsSync(join(absRoot, "VERIFY.md")),
    ciWorkflow: ciWorkflows.length > 0,
    ciWorkflowFiles: ciWorkflows,
  };

  const checkItems = [checks.agentsMd, checks.claudeMd, checks.verifyMd, checks.ciWorkflow];
  const passedChecks = checkItems.filter(Boolean).length;
  const totalChecks = checkItems.length;
  const status = passedChecks === totalChecks
    ? "READY"
    : passedChecks >= 2
      ? "PARTIAL"
      : "NEEDS_SETUP";

  const summary = {
    fileCount: project.fileCount,
    factCount: project.factCount,
    testFileCount,
    stack: { languages, frameworks },
    manifests,
    testRunners,
    entryPoints,
  };

  const validProfileIds = loadValidProjectProfileIds();
  const suggestedProfiles = buildSuggestedProfiles(summary, allDeps, validProfileIds, aiLlmAdvisory);
  const recommendations = buildRecommendations(checks, summary, robotics, aiLlmAdvisory);

  const hasPython = languages.some((l) => l.name === "python")
    || manifests.some((m) => m.ecosystem === "python");
  const roboticsMeta = robotics.active
    ? {
        domainProfile: ROBOTICS_DOMAIN_PROFILE,
        robotics: {
          active: true,
          reason: robotics.reason,
          indicators: robotics.indicators,
          recommendedTools: getRoboticsNativeTools({ hasPython }),
        },
      }
    : {};

  const aiMeta = aiLlmAdvisory ? { aiLlmAdvisory } : {};

  return {
    ok: true,
    root: absRoot,
    readOnly: !shouldPersist,
    cacheWritten: shouldPersist ? ".ske/" : null,
    scanMode: scanResult.stats.mode,
    readiness: { status, passed: passedChecks, total: totalChecks },
    summary,
    checks,
    suggestedProfiles,
    recommendations,
    ...aiMeta,
    ...roboticsMeta,
  };
}

export function formatAdoptReport(result) {
  const lines = [];
  lines.push(`adopt: readiness=${result.readiness.status} (${result.readiness.passed}/${result.readiness.total}) root=${result.root}`);
  const cacheNote = result.cacheWritten ? `cache written: ${result.cacheWritten}` : "no cache written";
  lines.push(`adopt: mode=${result.readOnly ? "read-only" : "persist"} (${cacheNote}, scan=${result.scanMode})`);
  lines.push(`adopt: files=${result.summary.fileCount} facts=${result.summary.factCount} testFiles=${result.summary.testFileCount}`);

  lines.push("");
  lines.push("Stack:");
  if (result.summary.stack.languages.length === 0) {
    lines.push("  - languages: (none detected)");
  } else {
    lines.push(`  - languages: ${result.summary.stack.languages.map((l) => `${l.name} (${l.fileCount})`).join(", ")}`);
  }
  lines.push(`  - frameworks: ${result.summary.stack.frameworks.length > 0 ? result.summary.stack.frameworks.join(", ") : "(none detected)"}`);

  lines.push("Manifests:");
  if (result.summary.manifests.length === 0) lines.push("  (none)");
  for (const m of result.summary.manifests) {
    lines.push(`  - ${m.path} (${m.ecosystem}${m.name ? `, ${m.name}` : ""})`);
  }

  lines.push("Test runners:");
  if (result.summary.testRunners.length === 0) lines.push("  (none)");
  for (const tr of result.summary.testRunners) {
    lines.push(`  - ${tr.command} [${tr.kind}] <- ${tr.source}`);
  }

  lines.push("Entry points:");
  if (result.summary.entryPoints.length === 0) lines.push("  (none)");
  for (const ep of result.summary.entryPoints) {
    lines.push(`  - ${ep}`);
  }

  lines.push("Governance checks:");
  lines.push(`  - AGENTS.md: ${result.checks.agentsMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - CLAUDE.md: ${result.checks.claudeMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - VERIFY.md: ${result.checks.verifyMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - CI workflow: ${result.checks.ciWorkflow ? `PRESENT (${result.checks.ciWorkflowFiles.join(", ")})` : "MISSING"}`);

  if (result.aiLlmAdvisory?.detected) {
    lines.push("AI/LLM advisory:");
    lines.push(`  - signals: ${result.aiLlmAdvisory.signals.join(", ")}`);
    if (result.aiLlmAdvisory.sources.length > 0) {
      lines.push(`  - sources: ${result.aiLlmAdvisory.sources.join(", ")}`);
    }
    for (const note of result.aiLlmAdvisory.notes) {
      lines.push(`  - ${note}`);
    }
  }

  if (Array.isArray(result.suggestedProfiles) && result.suggestedProfiles.length > 0) {
    lines.push("Suggested project profiles:");
    for (const sp of result.suggestedProfiles) {
      lines.push(`  - ${sp.id}: ${sp.reason}`);
    }
  }

  if (result.robotics?.active) {
    lines.push("Domain pack: robotics (ROS 2)");
    if (result.robotics.indicators.length > 0) {
      lines.push(`  - indicators: ${result.robotics.indicators.join(", ")}`);
    }
    lines.push("  - native tools:");
    for (const tool of result.robotics.recommendedTools) {
      lines.push(`    - ${tool.tool}: ${tool.command} — ${tool.reason}`);
    }
  }

  lines.push("Next steps:");
  result.recommendations.forEach((rec, i) => {
    lines.push(`  ${i + 1}. ${rec}`);
  });

  return lines.join("\n");
}
