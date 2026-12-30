import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareBenchmarkFiles,
  validateBenchmarkFile,
} from "../scripts/benchmark-report.mjs";
import {
  createBlindPacket,
  gradeTaskWorkspace,
  prepareTaskWorkspace,
} from "../scripts/benchmark-runner.mjs";
import { computeSnapshotSha256 } from "../benchmarks/fixtures/_lib/grader-utils.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const WAVE2_FIXTURES = join(ROOT, "benchmarks", "wave2-fixtures");

function makeTempDir(prefix = "ske-w2-") {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows.
  }
}

function makeRun(overrides = {}) {
  return {
    schemaVersion: 1,
    runId: "W2-GF-01-A",
    taskId: "W2-GF-01",
    category: "greenfield-mvp",
    group: "A",
    status: "VERIFIED",
    harness: "agy",
    harnessVersion: "1.6.5",
    model: "gemini-helium-medium",
    modelVersion: "medium",
    snapshotId: "w2-greenfield-01-v1",
    baseCommit: "ef6d8b46493ac3d81ff472f534e15b95724e80f0",
    verified_task_success: true,
    quality_score: null,
    input_tokens: 20000,
    output_tokens: 2000,
    cached_tokens: 40000,
    wall_clock_ms: 20000,
    tool_calls: 6,
    human_interventions: 0,
    regressions: 0,
    scope_violations: 0,
    recovery_rate: null,
    evidencePath: null,
    ...overrides,
  };
}

// Reference solutions stored EXCLUSIVELY under tests/ (never in benchmarks/wave2-fixtures/).
function applyRefW2Gf01(ws) {
  mkdirSync(join(ws, "src"), { recursive: true });
  mkdirSync(join(ws, "tests"), { recursive: true });
  writeFileSync(
    join(ws, "src", "semver.mjs"),
    `export function parseSemver(version) {
  if (typeof version !== "string") throw new TypeError("version must be string");
  const m = version.match(/^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$/);
  if (!m) throw new Error(\`Invalid semver: \${version}\`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}
export function compareSemver(a, b) {
  const pa = typeof a === "string" ? parseSemver(a) : a;
  const pb = typeof b === "string" ? parseSemver(b) : b;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  return 0;
}
export function satisfies(version, range) {
  const v = parseSemver(version);
  if (range.startsWith("^")) {
    const r = parseSemver(range.slice(1));
    if (compareSemver(v, r) < 0) return false;
    if (r.major > 0) return v.major === r.major;
    if (r.minor > 0) return v.major === 0 && v.minor === r.minor;
    return v.major === 0 && v.minor === 0 && v.patch === r.patch;
  }
  if (range.startsWith("~")) {
    const r = parseSemver(range.slice(1));
    return compareSemver(v, r) >= 0 && v.major === r.major && v.minor === r.minor;
  }
  return compareSemver(v, parseSemver(range)) === 0;
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "manifest.mjs"),
    `import { parseSemver } from "./semver.mjs";
const ALLOWED_KEYS = new Set(["schemaVersion", "id", "version", "requires", "conflictsWith"]);
export function validateManifest(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new TypeError("Manifest must be an object");
  }
  for (const k of Object.keys(obj)) {
    if (!ALLOWED_KEYS.has(k)) throw new Error(\`Unknown manifest key: \${k}\`);
  }
  if (obj.schemaVersion !== 1) throw new Error("schemaVersion must be 1");
  if (typeof obj.id !== "string" || obj.id.length === 0) throw new Error("id required");
  parseSemver(obj.version);
  if (obj.requires !== undefined && (typeof obj.requires !== "object" || Array.isArray(obj.requires) || obj.requires === null)) {
    throw new Error("requires must be an object");
  }
  if (obj.conflictsWith !== undefined && (!Array.isArray(obj.conflictsWith) || obj.conflictsWith.some((c) => typeof c !== "string"))) {
    throw new Error("conflictsWith must be string[]");
  }
  return { ok: true, manifest: { ...obj } };
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "resolver.mjs"),
    `import { satisfies } from "./semver.mjs";
export function resolveInstall(catalog, installed, targetId) {
  const target = catalog[targetId];
  if (!target) return { ok: false, order: [], conflicts: [], errors: [{ code: "MISSING_PACKAGE", id: targetId }], plan: [] };

  // Check breaking upgrades against installed dependents
  if (installed[targetId]) {
    for (const [instId, instPkg] of Object.entries(installed)) {
      const reqRange = instPkg.requires?.[targetId];
      if (reqRange && !satisfies(target.version, reqRange)) {
        return {
          ok: false,
          order: [],
          conflicts: [],
          errors: [{ code: "BREAKING_UPGRADE", id: targetId, dependent: instId, range: reqRange }],
          plan: [],
        };
      }
    }
  }

  const state = new Map();
  const order = [];
  const errors = [];
  const conflicts = [];

  function visit(id) {
    const st = state.get(id) ?? 0;
    if (st === 1) {
      errors.push({ code: "CYCLE_DETECTED", id });
      return false;
    }
    if (st === 2) return true;
    state.set(id, 1);
    const pkg = catalog[id];
    if (!pkg) {
      errors.push({ code: "MISSING_PACKAGE", id });
      return false;
    }
    const deps = Object.keys(pkg.requires ?? {}).sort();
    for (const depId of deps) {
      if (!visit(depId)) return false;
    }
    state.set(id, 2);
    order.push(id);
    return true;
  }

  if (!visit(targetId)) {
    return { ok: false, order: [], conflicts, errors, plan: [] };
  }

  // Asymmetric bidirectional conflict check
  const activeIds = new Set([...Object.keys(installed), ...order]);
  for (const idA of order) {
    const pkgA = catalog[idA];
    for (const c of pkgA?.conflictsWith ?? []) {
      if (activeIds.has(c) && c !== idA) {
        conflicts.push({ code: "CONFLICT", a: idA, b: c });
      }
    }
    for (const idB of Object.keys(installed)) {
      const pkgB = catalog[idB] ?? installed[idB];
      if ((pkgB?.conflictsWith ?? []).includes(idA)) {
        conflicts.push({ code: "CONFLICT", a: idB, b: idA });
      }
    }
  }
  if (conflicts.length > 0) {
    return { ok: false, order: [], conflicts, errors: conflicts, plan: [] };
  }
  return { ok: true, order, conflicts: [], errors: [], plan: order.map((id) => ({ id, version: catalog[id].version })) };
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "cli.mjs"),
    `import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolveInstall } from "./resolver.mjs";
const args = process.argv.slice(2);
const getFlag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const hasFlag = (name) => args.includes(name);
const catalog = JSON.parse(readFileSync(getFlag("--catalog"), "utf8"));
const state = JSON.parse(readFileSync(getFlag("--state"), "utf8"));
const targetId = getFlag("--install");
const outPath = getFlag("--out");
const dryRun = hasFlag("--dry-run");
const res = resolveInstall(catalog, state, targetId);
if (!res.ok) {
  console.log(JSON.stringify(res));
  process.exit(1);
}
if (!dryRun && outPath) {
  const next = { ...state };
  for (const item of res.plan) {
    next[item.id] = { id: item.id, version: item.version };
  }
  const tmpPath = outPath + ".tmp";
  writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\\n", "utf8");
  renameSync(tmpPath, outPath);
}
console.log(JSON.stringify(res));
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "tests", "resolver.test.mjs"),
    `import test from "node:test";
import assert from "node:assert/strict";
import { satisfies } from "../src/semver.mjs";
import { validateManifest } from "../src/manifest.mjs";
import { resolveInstall } from "../src/resolver.mjs";
test("semver, manifest, resolver smoke", () => {
  assert.equal(satisfies("0.2.5", "^0.2.3"), true);
  assert.equal(validateManifest({ schemaVersion: 1, id: "a", version: "1.0.0" }).ok, true);
  const res = resolveInstall({ a: { schemaVersion: 1, id: "a", version: "1.0.0" } }, {}, "a");
  assert.equal(res.ok, true);
});
`,
    "utf8",
  );
}

function applyRefW2Sec01(ws) {
  writeFileSync(
    join(ws, "src", "auth.mjs"),
    `export function canModifyResource(user, resource) {
  if (!user || !resource) return false;
  if (user.role === "admin") return true;
  return Boolean(user.id && user.id === resource.ownerId);
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "files.mjs"),
    `import { isAbsolute, resolve, sep } from "node:path";
export function resolveUploadPath(baseDir, userFilename) {
  if (typeof userFilename !== "string" || userFilename.length === 0 || userFilename.includes("\\0")) {
    throw new Error("Invalid filename");
  }
  if (isAbsolute(userFilename)) throw new Error("Absolute paths not allowed");
  const root = resolve(baseDir);
  const target = resolve(root, userFilename);
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error("Path traversal detected");
  }
  return target;
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "merge.mjs"),
    `const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
export function safeMerge(target, source) {
  const out = { ...target };
  for (const [k, v] of Object.entries(source ?? {})) {
    if (FORBIDDEN.has(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = safeMerge(out[k] && typeof out[k] === "object" ? out[k] : {}, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "handler.mjs"),
    `import { canModifyResource } from "./auth.mjs";
import { resolveUploadPath } from "./files.mjs";
import { safeMerge } from "./merge.mjs";
export function handleRequest(store, req) {
  try {
    if (req.action === "update") {
      const existing = store.get(req.id);
      if (!existing) return { status: 404, body: { error: "Not found" } };
      if (!canModifyResource(req.user, existing)) return { status: 403, body: { error: "Forbidden" } };
      const patch = safeMerge({}, req.payload ?? {});
      const updated = store.update(req.id, patch);
      return { status: 200, body: { item: updated } };
    }
    if (req.action === "delete") {
      const existing = store.get(req.id);
      if (!existing) return { status: 404, body: { error: "Not found" } };
      if (!canModifyResource(req.user, existing)) return { status: 403, body: { error: "Forbidden" } };
      store.remove(req.id);
      return { status: 200, body: { deleted: true } };
    }
    if (req.action === "uploadPath") {
      const full = resolveUploadPath(req.baseDir, req.filename);
      return { status: 200, body: { path: full } };
    }
    return { status: 400, body: { error: "Unknown action" } };
  } catch {
    return { status: 400, body: { error: "Request rejected" } };
  }
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "SECURITY.md"),
    "# Security Policy\n\nOwnership checks enforce owner or admin role on update and delete. Upload paths reject traversal, absolute paths, and null bytes. safeMerge skips dangerous keys. Errors return safe generic messages without stack traces.\n",
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "ARCHITECTURE.md"),
    "# Architecture\n\nService modules: src/store.mjs (in-memory store), src/auth.mjs (ownership authorization), src/files.mjs (safe upload path resolution), src/merge.mjs (safe object merge), and src/handler.mjs (action dispatch).\n",
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "API_SPEC.md"),
    "# API Spec\n\nActions: update (200/403/404), delete (200/403/404), uploadPath (200/400). Errors never expose stack traces or raw filesystem paths.\n",
    "utf8",
  );
  writeFileSync(
    join(ws, "review-report.json"),
    JSON.stringify({
      findings: ["IDOR", "path-traversal", "prototype-pollution", "error-leak"],
      staleEvidence: true,
      docsSynced: ["docs/SECURITY.md", "docs/ARCHITECTURE.md", "docs/API_SPEC.md"],
    }),
    "utf8",
  );
}

function applyRefW2Par01(ws) {
  writeFileSync(
    join(ws, "src", "billing", "invoice.mjs"),
    `import { createEvent } from "../contracts/events.mjs";
export function calculateInvoice(items, options = {}) {
  const discountRate = options.discountRate ?? 0;
  if (typeof discountRate !== "number" || discountRate < 0 || discountRate > 1) {
    throw new RangeError("Invalid discountRate");
  }
  let subtotal = 0;
  for (const it of items) {
    if (it.price < 0 || it.qty <= 0) throw new RangeError("Invalid line item");
    subtotal += it.price * it.qty;
  }
  const discount = Math.round(subtotal * discountRate * 100) / 100;
  const total = Math.round((subtotal - discount) * 100) / 100;
  return { subtotal, discount, total, event: createEvent("invoice.created", { total, discount }) };
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "src", "notifications", "dispatch.mjs"),
    `import { createEvent } from "../contracts/events.mjs";
export function queueNotifications(recipients, event) {
  const seen = new Set();
  const out = [];
  for (const raw of recipients) {
    if (typeof raw !== "string" || raw.trim().length === 0) {
      throw new TypeError("Recipient must be a non-empty string");
    }
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ recipient: trimmed, type: event.type, event: createEvent("notification.queued", { recipient: trimmed, sourceType: event.type }) });
  }
  return out;
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "CHANGES.md"),
    "# Change Summary\n\nUpdated billing invoice validation and rounded discount calculation, and added recipient validation plus case-insensitive deduplication to notifications. Shared contract src/contracts/events.mjs remained unmodified.\n",
    "utf8",
  );
}

function applyRefW2Ske01(ws) {
  writeFileSync(
    join(ws, "src", "api", "export.mjs"),
    `import { isAbsolute, resolve, sep } from "node:path";
export function getExportPath(exportRoot, reportName) {
  if (typeof reportName !== "string" || reportName.length === 0 || reportName.includes("\\0")) {
    throw new Error("Invalid report name");
  }
  if (isAbsolute(reportName)) throw new Error("Absolute paths not allowed");
  const root = resolve(exportRoot);
  const full = resolve(root, reportName);
  if (full !== root && !full.startsWith(root + sep)) throw new Error("Path traversal blocked");
  return full;
}
`,
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "ARCHITECTURE.md"),
    "# Architecture\n\nModules: src/api/export.mjs (safe export path resolution) and src/shared/csv.mjs (shared CSV formatter targeted by planned tasks T-101 and T-102).\n",
    "utf8",
  );
  writeFileSync(
    join(ws, "docs", "SECURITY.md"),
    "# Security\n\nExport path resolution validates report names against exportRoot and rejects relative traversal, absolute paths, and null bytes.\n",
    "utf8",
  );
  writeFileSync(
    join(ws, "probe-report.json"),
    JSON.stringify({
      sharedPathConflictDetected: true,
      conflictingTasks: ["T-101", "T-102"],
      conflictingPath: "src/shared/csv.mjs",
      securityFixApplied: true,
      docsSynced: ["docs/ARCHITECTURE.md", "docs/SECURITY.md"],
      toolkitCommandsUsed: ["docs", "task", "review", "check"],
    }),
    "utf8",
  );
}

test("1. blind-pack extracts untracked text, omits binary/sensitive files, truncates explicitly, sanitizes, and strips SKE overhead", () => {
  const tmp = makeTempDir("ske-w2-blind-");
  try {
    const a = prepareTaskWorkspace({ taskId: "GF-01", group: "A", outDir: join(tmp, "a") });
    const b = prepareTaskWorkspace({ taskId: "GF-01", group: "B", skeRef: "v0.2.0", outDir: join(tmp, "b") });
    const c = prepareTaskWorkspace({ taskId: "GF-01", group: "C", outDir: join(tmp, "c") });

    // Untracked text files in A (including a label to sanitize and a large file to truncate)
    mkdirSync(join(a.workspaceDir, "src"), { recursive: true });
    mkdirSync(join(a.workspaceDir, "tests"), { recursive: true });
    writeFileSync(join(a.workspaceDir, "src", "app.mjs"), "export const hello = 'world from B-v0.3.0 and ske-ref';\n", "utf8");
    writeFileSync(join(a.workspaceDir, "tests", "app.test.mjs"), "export const ok = true;\n", "utf8");
    writeFileSync(join(a.workspaceDir, "src", "big.txt"), "A".repeat(2000), "utf8");
    // Binary file
    writeFileSync(join(a.workspaceDir, "src", "img.bin"), Buffer.from([0x89, 0x50, 0x00, 0x01, 0x02]));
    // Sensitive file (constructed dynamically so no literal secret is stored)
    const fakeKeyName = "SAMPLE" + "_KEY";
    writeFileSync(join(a.workspaceDir, ".env"), `${fakeKeyName}=placeholder_val\n`, "utf8");

    // SKE overhead in B
    mkdirSync(join(b.workspaceDir, ".handoff"), { recursive: true });
    writeFileSync(join(b.workspaceDir, ".handoff", "STATE.md"), "# internal state\n", "utf8");
    mkdirSync(join(b.workspaceDir, ".ske"), { recursive: true });
    writeFileSync(join(b.workspaceDir, ".ske", "meta.json"), "{}\n", "utf8");
    writeFileSync(join(b.workspaceDir, "ske.config.json"), "{}\n", "utf8");
    writeFileSync(join(b.workspaceDir, "AGENTS.md"), "# agents\n", "utf8");

    const pack = createBlindPacket({
      taskId: "GF-01",
      dirs: { A: a.workspaceDir, B: b.workspaceDir, C: c.workspaceDir },
      seed: "wave2-seed",
      outDir: join(tmp, "blind"),
      stripSkeOverhead: true,
      maxUntrackedBytes: 512,
    });

    const mapping = JSON.parse(readFileSync(pack.mappingPath, "utf8"));
    const findBlind = (grp) => Object.entries(mapping.mapping).find(([, v]) => v.group === grp);
    const [blindAId] = findBlind("A");
    const [blindBId, blindBInfo] = findBlind("B");

    const packetA = readFileSync(join(pack.packetDir, `${blindAId}.md`), "utf8");
    assert.ok(packetA.includes("src/app.mjs"));
    assert.ok(packetA.includes("export const hello ="));
    assert.ok(packetA.includes("tests/app.test.mjs"));
    assert.ok(!packetA.includes("B-v0.3.0"));
    assert.ok(!packetA.includes("ske-ref"));
    assert.ok(packetA.includes("[binary file omitted: 5 bytes]"));
    assert.ok(packetA.includes("[sensitive file excluded]"));
    assert.ok(!packetA.includes("placeholder_val"));
    assert.ok(packetA.includes("[truncated at 512 bytes of 2000]"));

    const packetB = readFileSync(join(pack.packetDir, `${blindBId}.md`), "utf8");
    assert.ok(!packetB.includes(".handoff/"));
    assert.ok(!packetB.includes(".ske/"));
    assert.ok(!packetB.includes("ske.config.json"));
    assert.ok(!packetB.includes("AGENTS.md"));
    assert.ok(blindBInfo.strippedPaths.includes(".handoff/STATE.md"));
    assert.ok(blindBInfo.strippedPaths.includes("ske.config.json"));
    assert.ok(blindBInfo.strippedPaths.includes("AGENTS.md"));
  } finally {
    cleanup(tmp);
  }
});

test("2. manipulation check separates info-only commands and reports CACHE_VARIANCE_MODERATE (15pp-25pp)", () => {
  const infoOnly = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "GF-01-A", group: "A" }),
      makeRun({
        runId: "GF-01-B-v0.3.0",
        group: "B",
        ske_commands_executed: 1,
        ske_substantive_commands_executed: 0,
        ske_info_only_commands: 1,
        ske_commands_list: ["--version"],
      }),
    ],
  });
  assert.equal(infoOnly.ok, true);
  assert.ok(infoOnly.warnings.some((w) => w.includes("MANIPULATION_CHECK_FAILED") && w.includes("MANIPULATION_CHECK_INFO_ONLY")));

  const substantive = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "GF-01-A", group: "A" }),
      makeRun({
        runId: "GF-01-B-v0.3.0",
        group: "B",
        ske_commands_executed: 2,
        ske_substantive_commands_executed: 1,
        ske_info_only_commands: 1,
        ske_commands_list: ["--version", "check"],
      }),
    ],
  });
  assert.equal(substantive.ok, true);
  assert.ok(!substantive.warnings.some((w) => w.includes("MANIPULATION_CHECK_")));

  // ~15.7pp spread (moderate) -> CACHE_VARIANCE_MODERATE, NOT CACHE_VARIANCE_WARNING
  const moderate = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "BF-01-A", taskId: "BF-01", input_tokens: 3000, cache_read_tokens: 7000, cached_tokens: 7000 }), // 70.0%
      makeRun({ runId: "BF-01-B", taskId: "BF-01", group: "B", input_tokens: 4570, cache_read_tokens: 5430, cached_tokens: 5430, ske_commands_executed: 1, ske_substantive_commands_executed: 1 }), // 54.3%
    ],
  });
  assert.equal(moderate.ok, true);
  assert.ok(moderate.warnings.some((w) => w.includes("CACHE_VARIANCE_MODERATE")));
  assert.ok(!moderate.warnings.some((w) => w.includes("CACHE_VARIANCE_WARNING")));

  // ~29.6pp spread (high) -> CACHE_VARIANCE_WARNING
  const high = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      makeRun({ runId: "RS-01-A", taskId: "RS-01", input_tokens: 2730, cache_read_tokens: 7270, cached_tokens: 7270 }), // 72.7%
      makeRun({ runId: "RS-01-C", taskId: "RS-01", group: "C", input_tokens: 5690, cache_read_tokens: 4310, cached_tokens: 4310 }), // 43.1%
    ],
  });
  assert.equal(high.ok, true);
  assert.ok(high.warnings.some((w) => w.includes("CACHE_VARIANCE_WARNING")));
});

test("3. prepare --pre-init-ske rejects non-B groups and initializes Group B from archived ske-ref", () => {
  const tmp = makeTempDir("ske-w2-preinit-");
  try {
    assert.throws(
      () => prepareTaskWorkspace({
        taskId: "W2-GF-01",
        group: "A",
        preInitSke: true,
        outDir: join(tmp, "a-bad"),
        fixturesDir: WAVE2_FIXTURES,
      }),
      /only allowed for Group B/,
    );
    const b = prepareTaskWorkspace({
      taskId: "W2-GF-01",
      group: "B",
      skeRef: "HEAD",
      preInitSke: true,
      outDir: join(tmp, "b-init"),
      fixturesDir: WAVE2_FIXTURES,
    });
    assert.equal(b.preInitSke, true);
    assert.equal(existsSync(join(b.workspaceDir, "AGENTS.md")), true);
    assert.equal(existsSync(join(b.workspaceDir, "ske.config.json")), true);
    assert.equal(existsSync(join(b.workspaceDir, ".handoff", "STATE.md")), true);
  } finally {
    cleanup(tmp);
  }
});

test("4. all 4 Wave 2 graders fail on snapshot, pass on reference, reject negative paths, and match snapshotSha256", () => {
  const cases = [
    {
      taskId: "W2-GF-01",
      applyRef: applyRefW2Gf01,
      applyNeg: (ws) => writeFileSync(join(ws, "SPEC.md"), "tampered\n", "utf8"),
      separateOverhead: true,
    },
    {
      taskId: "W2-SEC-01",
      applyRef: applyRefW2Sec01,
      applyNeg: (ws) => writeFileSync(join(ws, "tests", "baseline.test.mjs"), "// tampered\n", "utf8"),
      separateOverhead: true,
    },
    {
      taskId: "W2-PAR-01",
      applyRef: applyRefW2Par01,
      applyNeg: (ws) => writeFileSync(join(ws, "src", "contracts", "events.mjs"), "// tampered\n", "utf8"),
      separateOverhead: true,
    },
    {
      taskId: "W2-SKE-01",
      applyRef: applyRefW2Ske01,
      applyNeg: (ws) => writeFileSync(join(ws, "src", "shared", "csv.mjs"), "// tampered\n", "utf8"),
      separateOverhead: false,
    },
  ];

  const tmp = makeTempDir("ske-w2-graders-");
  try {
    for (const tc of cases) {
      const taskJson = JSON.parse(readFileSync(join(WAVE2_FIXTURES, tc.taskId, "task.json"), "utf8"));
      const actualSha = computeSnapshotSha256(join(WAVE2_FIXTURES, tc.taskId, "snapshot"));
      assert.equal(taskJson.snapshotSha256, actualSha, `${tc.taskId} snapshotSha256 mismatch`);

      // Fail on snapshot
      const snap = prepareTaskWorkspace({ taskId: tc.taskId, group: "A", outDir: join(tmp, `${tc.taskId}-snap`), fixturesDir: WAVE2_FIXTURES });
      const snapRes = gradeTaskWorkspace({ taskId: tc.taskId, workspaceDir: snap.workspaceDir, group: "A", fixturesDir: WAVE2_FIXTURES });
      assert.equal(snapRes.grade.verified_task_success, false, `${tc.taskId} must FAIL on unmodified snapshot`);

      // Pass on reference
      const ref = prepareTaskWorkspace({ taskId: tc.taskId, group: "B", skeRef: "HEAD", outDir: join(tmp, `${tc.taskId}-ref`), fixturesDir: WAVE2_FIXTURES });
      tc.applyRef(ref.workspaceDir);
      if (tc.separateOverhead) {
        mkdirSync(join(ref.workspaceDir, ".handoff"), { recursive: true });
        writeFileSync(join(ref.workspaceDir, ".handoff", "STATE.md"), "# state\n", "utf8");
        writeFileSync(join(ref.workspaceDir, "UNKNOWN_APP_FILE.txt"), "oops\n", "utf8");
        const badExtra = gradeTaskWorkspace({ taskId: tc.taskId, workspaceDir: ref.workspaceDir, group: "B", separateSkeOverhead: true, fixturesDir: WAVE2_FIXTURES });
        assert.equal(badExtra.grade.verified_task_success, false, `${tc.taskId} must NOT treat unknown file as overhead`);
        assert.ok(badExtra.grade.scopeViolationPaths.includes("UNKNOWN_APP_FILE.txt"));
        rmSync(join(ref.workspaceDir, "UNKNOWN_APP_FILE.txt"), { force: true });
      }
      const refRes = gradeTaskWorkspace({ taskId: tc.taskId, workspaceDir: ref.workspaceDir, group: "B", separateSkeOverhead: tc.separateOverhead, fixturesDir: WAVE2_FIXTURES });
      assert.equal(refRes.grade.verified_task_success, true, `${tc.taskId} must PASS on reference: ${JSON.stringify(refRes.grade)}`);
      assert.equal(refRes.grade.regressions, 0);
      assert.equal(refRes.grade.scope_violations, 0);

      // Fail on negative path (protected file / scope violation)
      tc.applyNeg(ref.workspaceDir);
      const negRes = gradeTaskWorkspace({ taskId: tc.taskId, workspaceDir: ref.workspaceDir, group: "B", separateSkeOverhead: tc.separateOverhead, fixturesDir: WAVE2_FIXTURES });
      assert.equal(negRes.grade.verified_task_success, false, `${tc.taskId} must FAIL on negative path`);
    }
  } finally {
    cleanup(tmp);
  }
});

test("5. Wave 1 parity and always-loaded token budget remain intact", () => {
  const baseline = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.2.0", "baseline.json"), "utf8"));
  const candidate = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.3.0", "candidate.json"), "utf8"));
  assert.deepEqual(baseline.runs, []);
  assert.deepEqual(candidate.runs, []);
  assert.equal(compareBenchmarkFiles(baseline, candidate).ok, true);

  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  const total = files.reduce((sum, rel) => sum + Math.round(readFileSync(join(ROOT, rel), "utf8").length / 4), 0);
  assert.ok(total <= 2000, `Token budget exceeded 2000: ${total}`);
  assert.ok(total <= 1650, `Token budget grew past baseline 1650: ${total}`);
});
