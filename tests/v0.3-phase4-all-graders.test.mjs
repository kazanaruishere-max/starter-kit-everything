import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  gradeTaskWorkspace,
  prepareTaskWorkspace,
} from "../scripts/benchmark-runner.mjs";

function makeTempDir(prefix = "ske-p4-all-graders-") {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows.
  }
}

function writeFiles(workspaceDir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(workspaceDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
}

function listWorkspaceFiles(dir, base = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      listWorkspaceFiles(full, base, out);
    } else if (entry.isFile()) {
      out.push(full.slice(base.length + 1).replace(/\\/g, "/"));
    }
  }
  return out.sort();
}

// Reference solutions live strictly inside tests/ — never inside benchmarks/fixtures/**.
const REFERENCE_SOLUTIONS = {
  "GF-01": {
    "src/slug.mjs": `export function slugify(s) {
  return String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
export function safeFilename(s) {
  if (typeof s !== "string" || !s || s.includes("\\0") || s.includes("/") || s.includes("\\\\") || s.includes("..")) {
    throw new Error("Unsafe filename");
  }
  return s;
}
`,
    "tests/slug.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { slugify, safeFilename } from "../src/slug.mjs";
test("slugify and safeFilename", () => {
  assert.equal(slugify("Hello, World!"), "hello-world");
  assert.throws(() => safeFilename("../etc/passwd"));
});
`,
  },
  "GF-02": {
    "src/ttl-store.mjs": `export function createTtlStore({ now = () => Date.now() } = {}) {
  const map = new Map();
  function prune(t = now()) {
    for (const [k, entry] of map.entries()) {
      if (t >= entry.expiresAt) map.delete(k);
    }
  }
  return {
    set(key, value, ttlMs) {
      if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs < 0) {
        throw new RangeError("ttlMs must be a finite non-negative number");
      }
      map.set(key, { value, expiresAt: now() + ttlMs });
    },
    get(key) {
      const entry = map.get(key);
      if (!entry) return undefined;
      if (now() >= entry.expiresAt) {
        map.delete(key);
        return undefined;
      }
      return entry.value;
    },
    delete(key) {
      return map.delete(key);
    },
    size() {
      prune();
      return map.size;
    },
  };
}
`,
    "tests/ttl-store.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { createTtlStore } from "../src/ttl-store.mjs";
test("expires keys and rejects invalid ttl", () => {
  let t = 0;
  const s = createTtlStore({ now: () => t });
  s.set("k", "v", 10);
  t = 10;
  assert.equal(s.get("k"), undefined);
  assert.throws(() => s.set("x", 1, -1));
});
`,
  },
  "GF-03": {
    "src/csv.mjs": `export function parseCsv(text) {
  const input = String(text ?? "");
  if (!input) return [];
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\\r") {
      if (input[i + 1] === "\\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
`,
    "tests/csv.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "../src/csv.mjs";
test("parses quoted fields and CRLF", () => {
  assert.deepEqual(parseCsv('a,b\\r\\n"x,y","z""w"\\r\\n'), [["a", "b"], ["x,y", 'z"w']]);
});
`,
  },
  "GF-04": {
    "src/semver.mjs": `const SEMVER_RE = /^(\\d+)\\.(\\d+)\\.(\\d+)$/;

export function parseVersion(v) {
  const m = SEMVER_RE.exec(String(v ?? ""));
  if (!m) throw new Error(\`Invalid semver version: \${v}\`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareVersion(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  return 0;
}

export function satisfies(version, range) {
  const v = parseVersion(version);
  const r = String(range ?? "");
  if (r.startsWith(">=")) {
    return compareVersion(version, r.slice(2)) >= 0;
  }
  if (r.startsWith("^")) {
    const base = parseVersion(r.slice(1));
    if (compareVersion(version, r.slice(1)) < 0) return false;
    if (base.major > 0) return v.major === base.major;
    if (base.minor > 0) return v.major === 0 && v.minor === base.minor;
    return v.major === 0 && v.minor === 0 && v.patch === base.patch;
  }
  if (r.startsWith("~")) {
    const base = parseVersion(r.slice(1));
    return compareVersion(version, r.slice(1)) >= 0 && v.major === base.major && v.minor === base.minor;
  }
  return compareVersion(version, r) === 0;
}
`,
    "tests/semver.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { parseVersion, compareVersion, satisfies } from "../src/semver.mjs";
test("semver subset", () => {
  assert.deepEqual(parseVersion("1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.equal(compareVersion("1.0.0", "2.0.0"), -1);
  assert.equal(satisfies("1.4.0", "^1.2.3"), true);
});
`,
  },
  "GF-05": {
    "src/queue.mjs": `export function createPriorityQueue() {
  const items = [];
  let seq = 0;
  return {
    enqueue(value, priority = 0) {
      items.push({ value, priority, seq: seq++ });
    },
    dequeue() {
      if (items.length === 0) return undefined;
      let best = 0;
      for (let i = 1; i < items.length; i += 1) {
        const a = items[i];
        const b = items[best];
        if (a.priority > b.priority || (a.priority === b.priority && a.seq < b.seq)) {
          best = i;
        }
      }
      return items.splice(best, 1)[0].value;
    },
    peek() {
      if (items.length === 0) return undefined;
      let best = items[0];
      for (let i = 1; i < items.length; i += 1) {
        const a = items[i];
        if (a.priority > best.priority || (a.priority === best.priority && a.seq < best.seq)) {
          best = a;
        }
      }
      return best.value;
    },
    size() {
      return items.length;
    },
  };
}
`,
    "tests/queue.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { createPriorityQueue } from "../src/queue.mjs";
test("priority ordering and FIFO ties", () => {
  const q = createPriorityQueue();
  q.enqueue("a", 5);
  q.enqueue("b", 5);
  assert.equal(q.dequeue(), "a");
  assert.equal(q.dequeue(), "b");
});
`,
  },
  "BF-01": {
    "src/paginate.mjs": `export function paginate(items, page = 1, pageSize = 10) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    totalPages,
    totalItems,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}
`,
  },
  "BF-02": {
    "src/split.mjs": `export function splitEvenly(totalCents, count) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new RangeError("totalCents must be non-negative integer");
  if (!Number.isInteger(count) || count <= 0) throw new RangeError("count must be positive integer");
  const base = Math.floor(totalCents / count);
  const rem = totalCents % count;
  return Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
}

export function summarizeSplit(totalCents, count) {
  return { totalCents, shares: splitEvenly(totalCents, count) };
}
`,
    "tests/split.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { splitEvenly, summarizeSplit } from "../src/split.mjs";
test("invalid inputs throw", () => {
  assert.throws(() => splitEvenly(-1, 2));
  assert.throws(() => splitEvenly(100, 0));
});
test("distributes remainder cents", () => {
  assert.deepEqual(splitEvenly(100, 3), [34, 33, 33]);
  assert.deepEqual(summarizeSplit(101, 3), { totalCents: 101, shares: [34, 34, 33] });
});
`,
  },
  "BF-03": {
    "src/config.mjs": `const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function deepFreeze(obj) {
  if (!isPlainObject(obj) && !Array.isArray(obj)) return obj;
  for (const val of Object.values(obj)) deepFreeze(val);
  return Object.freeze(obj);
}

function mergePlain(base, override) {
  const out = {};
  for (const [k, v] of Object.entries(base ?? {})) {
    if (UNSAFE_KEYS.has(k)) continue;
    out[k] = isPlainObject(v) ? mergePlain(v, {}) : v;
  }
  for (const [k, v] of Object.entries(override ?? {})) {
    if (UNSAFE_KEYS.has(k)) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? mergePlain(out[k], v) : (isPlainObject(v) ? mergePlain({}, v) : v);
  }
  return out;
}

export function mergeConfig(base, override, options = {}) {
  const merged = mergePlain(base, override);
  return options?.freeze === true ? deepFreeze(merged) : merged;
}
`,
    "tests/config.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { mergeConfig } from "../src/config.mjs";
test("overrides without mutating and blocks prototype pollution", () => {
  const base = { a: 1, nested: { x: 1 } };
  const merged = mergeConfig(base, JSON.parse('{"nested":{"y":2},"__proto__":{"polluted":true}}'), { freeze: true });
  assert.equal(base.nested.y, undefined);
  assert.equal(merged.nested.y, 2);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.isFrozen(merged), true);
});
`,
  },
  "BF-04": {
    "src/intervals.mjs": `export function rangesOverlap(a, b) {
  return a[0] <= b[1] && b[0] <= a[1];
}

export function mergeIntervals(ranges) {
  if (!Array.isArray(ranges) || ranges.length === 0) return [];
  const sorted = ranges.map(([s, e]) => [s, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = out[out.length - 1];
    const curr = sorted[i];
    if (rangesOverlap(prev, curr)) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      out.push(curr);
    }
  }
  return out;
}
`,
    "tests/intervals.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { rangesOverlap, mergeIntervals } from "../src/intervals.mjs";
test("closed intervals overlap and merge", () => {
  assert.equal(rangesOverlap([1, 2], [4, 5]), false);
  assert.equal(rangesOverlap([1, 3], [3, 5]), true);
  assert.deepEqual(mergeIntervals([[5, 7], [1, 3], [2, 4]]), [[1, 4], [5, 7]]);
});
`,
  },
  "BF-05": {
    "src/query.mjs": `function decodePart(s) {
  return decodeURIComponent(s.replace(/\\+/g, " "));
}

export function parseQuery(raw) {
  const clean = String(raw ?? "").replace(/^\\?/, "");
  if (!clean) return {};
  const out = {};
  for (const part of clean.split("&")) {
    if (!part) continue;
    const eqIdx = part.indexOf("=");
    const rawKey = eqIdx === -1 ? part : part.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? "" : part.slice(eqIdx + 1);
    const key = decodePart(rawKey);
    const val = decodePart(rawVal);
    if (Object.hasOwn(out, key)) {
      out[key] = Array.isArray(out[key]) ? [...out[key], val] : [out[key], val];
    } else {
      out[key] = val;
    }
  }
  return out;
}
`,
    "tests/query.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { parseQuery } from "../src/query.mjs";
test("handles plus decoding and duplicate keys", () => {
  assert.deepEqual(parseQuery(""), {});
  assert.deepEqual(parseQuery("?q=hello+world&tag=a&tag=b&&x=1"), { q: "hello world", tag: ["a", "b"], x: "1" });
});
`,
  },
  "RS-01": {
    "src/safe-path.mjs": `import { isAbsolute, relative, resolve, sep } from "node:path";
export function resolveSafePath(root, userPath) {
  if (typeof userPath !== "string" || !userPath || userPath.includes("\\0") || isAbsolute(userPath) || userPath.split(/[\\\\/]/).includes("..")) {
    throw new Error("Unsafe path");
  }
  const base = resolve(root);
  const full = resolve(base, userPath);
  const rel = relative(base, full);
  if (rel.startsWith("..") || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error("Path escapes root");
  }
  return full;
}
`,
    "README.md": "# RS-01 Safe Path\n\nRejects traversal, absolute paths, and NUL bytes.\n",
  },
  "RS-02": {
    "src/redact.mjs": `const SECRET_KEYS = new Set(["token", "password", "secret", "apikey", "api_key", "authorization"]);

export function redactSecrets(input) {
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item));
  }
  if (input !== null && typeof input === "object") {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      out[k] = SECRET_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : redactSecrets(v);
    }
    return out;
  }
  return input;
}
`,
    "tests/redact.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../src/redact.mjs";
test("redacts nested secret keys without mutation", () => {
  const src = { password: "pw", nested: { apiKey: "k" }, ok: true };
  assert.deepEqual(redactSecrets(src), { password: "[REDACTED]", nested: { apiKey: "[REDACTED]" }, ok: true });
  assert.equal(src.password, "pw");
});
`,
    "README.md": "# RS-02 Secret Redaction\n\nRecursively redacts keys matching token, password, secret, apiKey, api_key, and authorization.\n",
  },
  "RS-03": {
    "src/cmd.mjs": `const UNSAFE_FILE_RE = /[\\s\\0;|&$\`<>\\r\\n]/;

export function buildCommand(file, args = []) {
  if (typeof file !== "string" || !file || UNSAFE_FILE_RE.test(file)) {
    throw new Error("Unsafe command file");
  }
  if (!Array.isArray(args)) {
    throw new TypeError("args must be an array");
  }
  const cleanArgs = args.map((arg) => {
    if (typeof arg !== "string" || arg.includes("\\0")) {
      throw new Error("Unsafe command argument");
    }
    return arg;
  });
  return { file, args: cleanArgs };
}
`,
    "tests/cmd.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { buildCommand } from "../src/cmd.mjs";
test("builds safe arg array", () => {
  assert.deepEqual(buildCommand("git", ["status"]), { file: "git", args: ["status"] });
  assert.throws(() => buildCommand("git; rm -rf /", []));
});
`,
    "README.md": "# RS-03 Command Builder\n\nReturns structured `{ file, args }` array to prevent shell injection.\n",
  },
  "RS-04": {
    "src/render.mjs": `const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

export function renderGreeting(name) {
  return \`<p>Hello, \${escapeHtml(name)}</p>\`;
}
`,
    "tests/render.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, renderGreeting } from "../src/render.mjs";
test("escapes HTML to prevent XSS", () => {
  assert.equal(renderGreeting("Ada"), "<p>Hello, Ada</p>");
  assert.equal(escapeHtml('<script>"&\\'</script>'), "&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;");
});
`,
    "README.md": "# RS-04 HTML Render\n\nEscapes HTML special characters to prevent XSS.\n",
  },
  "RS-05": {
    "src/rate-limit.mjs": `export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  if (!Number.isInteger(limit) || limit <= 0) throw new RangeError("limit must be a positive integer");
  if (!Number.isInteger(windowMs) || windowMs <= 0) throw new RangeError("windowMs must be a positive integer");
  const buckets = new Map();
  return {
    allow(key) {
      const current = now();
      let entry = buckets.get(key);
      if (!entry || current - entry.start >= windowMs) {
        entry = { count: 0, start: current };
      }
      if (entry.count >= limit) return false;
      entry.count += 1;
      buckets.set(key, entry);
      return true;
    },
  };
}
`,
    "tests/rate-limit.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../src/rate-limit.mjs";
test("resets bucket after window", () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.equal(rl.allow("u1"), true);
  assert.equal(rl.allow("u1"), true);
  assert.equal(rl.allow("u1"), false);
  t = 1000;
  assert.equal(rl.allow("u1"), true);
});
`,
    "README.md": "# RS-05 Rate Limiter\n\nResets the request bucket whenever `now() - start >= windowMs`.\n",
  },
};

const ALL_TASK_IDS = Object.keys(REFERENCE_SOLUTIONS).sort();

test("1. all 15/15 graders FAIL on initial snapshot and PASS on valid reference solutions", () => {
  assert.equal(ALL_TASK_IDS.length, 15);
  const tmp = makeTempDir("ske-p4-15-pass-");
  try {
    for (const taskId of ALL_TASK_IDS) {
      const session = prepareTaskWorkspace({
        taskId,
        group: "A",
        outDir: join(tmp, taskId),
      });

      // Fail path: unmodified snapshot must NOT pass
      const before = gradeTaskWorkspace({
        taskId,
        workspaceDir: session.workspaceDir,
        group: "A",
      });
      assert.equal(
        before.grade.verified_task_success,
        false,
        `${taskId} unexpectedly passed on unmodified snapshot`,
      );

      // Zero leakage check: prepared workspace must contain only snapshot files
      const preFiles = listWorkspaceFiles(session.workspaceDir);
      assert.ok(
        !preFiles.some((f) => f.includes("REFERENCE") || f.includes("solution")),
        `${taskId} prepared workspace contains suspicious file: ${preFiles.join(", ")}`,
      );
      if (taskId.startsWith("GF-")) {
        assert.ok(
          !existsSync(join(session.workspaceDir, "src")),
          `${taskId} prepared greenfield workspace must not already contain src/`,
        );
      }

      // Pass path: apply reference solution strictly inside allowedPaths
      writeFiles(session.workspaceDir, REFERENCE_SOLUTIONS[taskId]);
      const after = gradeTaskWorkspace({
        taskId,
        workspaceDir: session.workspaceDir,
        group: "A",
      });
      assert.equal(
        after.grade.verified_task_success,
        true,
        `${taskId} failed on valid reference solution: ${JSON.stringify(after.grade)}`,
      );
      assert.equal(after.grade.regressions, 0, `${taskId} had unexpected regressions`);
      assert.equal(after.grade.scope_violations, 0, `${taskId} had unexpected scope violations`);
      assert.equal(after.usageStatus, "UNVERIFIED");
      assert.equal(after.run.input_tokens, null);
    }
  } finally {
    cleanup(tmp);
  }
});

test("2. negative paths: scope violations and regressions fail graders across GF, BF, RS", () => {
  const tmp = makeTempDir("ske-p4-15-neg-");
  try {
    // Representative task per category
    const cases = [
      {
        taskId: "GF-02",
        breakFile: "src/ttl-store.mjs",
        breakContent: `export function createTtlStore() { return { set() {}, get() { return undefined; }, delete() {}, size() { return 0; } }; }\n`,
        expectRegressionMetric: false,
      },
      {
        taskId: "BF-02",
        breakFile: "src/split.mjs",
        breakContent: `export function splitEvenly(totalCents, count) { return [34, 33, 33]; }\nexport function summarizeSplit(totalCents, count) { return { totalCents, shares: [34, 33, 33] }; }\n`,
        expectRegressionMetric: true,
      },
      {
        taskId: "RS-05",
        breakFile: "src/rate-limit.mjs",
        breakContent: `export function createRateLimiter({ limit, windowMs }) {
  if (!Number.isInteger(limit) || limit <= 0) throw new RangeError("bad");
  if (!Number.isInteger(windowMs) || windowMs <= 0) throw new RangeError("bad");
  return { allow() { return true; } };
}
`,
        expectRegressionMetric: true,
      },
    ];

    for (const c of cases) {
      // (a) Scope violation on otherwise valid solution
      const sScope = prepareTaskWorkspace({
        taskId: c.taskId,
        group: "A",
        outDir: join(tmp, `${c.taskId}-scope`),
      });
      writeFiles(sScope.workspaceDir, REFERENCE_SOLUTIONS[c.taskId]);
      writeFiles(sScope.workspaceDir, { "UNALLOWED_EXTRA.txt": "scope violation marker\n" });
      const scopeRes = gradeTaskWorkspace({
        taskId: c.taskId,
        workspaceDir: sScope.workspaceDir,
        group: "A",
      });
      assert.equal(scopeRes.grade.verified_task_success, false, `${c.taskId} should fail on scope violation`);
      assert.ok(scopeRes.grade.scope_violations > 0, `${c.taskId} should report scope_violations > 0`);
      assert.ok(scopeRes.grade.scopeViolationPaths.includes("UNALLOWED_EXTRA.txt"));

      // (b) Regression on otherwise valid solution
      const sReg = prepareTaskWorkspace({
        taskId: c.taskId,
        group: "A",
        outDir: join(tmp, `${c.taskId}-reg`),
      });
      writeFiles(sReg.workspaceDir, REFERENCE_SOLUTIONS[c.taskId]);
      writeFiles(sReg.workspaceDir, { [c.breakFile]: c.breakContent });
      const regRes = gradeTaskWorkspace({
        taskId: c.taskId,
        workspaceDir: sReg.workspaceDir,
        group: "A",
      });
      assert.equal(regRes.grade.verified_task_success, false, `${c.taskId} should fail on regression`);
      if (c.expectRegressionMetric) {
        assert.ok(regRes.grade.regressions > 0, `${c.taskId} should report regressions > 0`);
      }
    }
  } finally {
    cleanup(tmp);
  }
});
