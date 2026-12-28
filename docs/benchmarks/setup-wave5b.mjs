#!/usr/bin/env node
// Deterministic setup script for SKE Wave 5B mini benchmark (Group A vs Group C).
// Zero runtime dependencies; cross-platform (Ubuntu / macOS / Windows); Node >= 18.
// Usage: node docs/benchmarks/setup-wave5b.mjs [--out <dir>] [--json]

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const SKE_ROOT = resolve(THIS_DIR, "..", "..");
const SKE_CLI = join(SKE_ROOT, "scripts", "ske.mjs");

function parseArgs(argv) {
  let outDir = null;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) {
      outDir = resolve(argv[++i]);
    } else if (a === "--json") {
      json = true;
    } else if (a === "--help" || a === "-h") {
      console.log("Usage: node docs/benchmarks/setup-wave5b.mjs [--out <dir>] [--json]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return { outDir, json };
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const dest = join(root, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content, "utf8");
  }
}

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || "").trim();
    throw new Error(`Command failed (${cmd} ${args.join(" ")}) in ${cwd}: ${detail}`);
  }
  return res;
}

function initGitRepo(dir, commitMessage) {
  run("git", ["init", "-b", "main"], dir);
  run("git", ["config", "user.name", "Benchmark Fixture"], dir);
  run("git", ["config", "user.email", "benchmark@example.invalid"], dir);
  run("git", ["add", "."], dir);
  run("git", ["commit", "-m", commitMessage], dir);
}

function task1Files() {
  return {
    "package.json": `${JSON.stringify(
      {
        name: "wave5b-task1-pricing",
        version: "0.1.0",
        private: true,
        type: "module",
        scripts: {
          test: "node --test tests/*.test.mjs",
        },
      },
      null,
      2,
    )}\n`,
    "README.md": `# wave5b-task1-pricing

Small Node.js ESM cart pricing module.

## Pricing rules
1. \`subtotal\` = sum of \`item.unitPrice * item.qty\`.
2. Apply \`discountPercent\` (0..100) to \`subtotal\` before tax. Reject values outside \`[0, 100]\` with a \`RangeError\`.
3. Compute \`tax\` from the discounted subtotal: \`discountedSubtotal * taxRate\`.
4. \`total\` = \`discountedSubtotal + tax + shippingFee\`, rounded to 2 decimal places.
`,
    "src/format.mjs": `export function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(amount, currency = "USD") {
  return \`\${currency} \${roundMoney(amount).toFixed(2)}\`;
}
`,
    "src/pricing.mjs": `import { roundMoney } from "./format.mjs";

export function calculateCartTotal({
  items = [],
  discountPercent = 0,
  taxRate = 0,
  shippingFee = 0,
} = {}) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  const discountAmount = subtotal * (discountPercent / 100);
  // BUG: tax is computed on pre-discount subtotal instead of discountedSubtotal,
  // and discountPercent outside [0, 100] is not rejected.
  const taxAmount = subtotal * taxRate;
  const discountedSubtotal = subtotal - discountAmount;
  const total = roundMoney(discountedSubtotal + taxAmount + shippingFee);

  return {
    subtotal: roundMoney(subtotal),
    discountAmount: roundMoney(discountAmount),
    taxAmount: roundMoney(taxAmount),
    shippingFee: roundMoney(shippingFee),
    total,
  };
}
`,
    "src/cart.mjs": `import { formatCurrency } from "./format.mjs";
import { calculateCartTotal } from "./pricing.mjs";

export function createCart(items = []) {
  return Object.freeze({
    items: Object.freeze(items.map((item) => Object.freeze({ ...item }))),
  });
}

export function summarizeCart(cart, options = {}) {
  const breakdown = calculateCartTotal({ items: cart.items, ...options });
  return {
    ...breakdown,
    displayTotal: formatCurrency(breakdown.total),
  };
}
`,
    "tests/pricing.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { calculateCartTotal } from "../src/pricing.mjs";
import { createCart, summarizeCart } from "../src/cart.mjs";

test("applies discount before calculating tax", () => {
  const result = calculateCartTotal({
    items: [{ sku: "A1", unitPrice: 100, qty: 2 }],
    discountPercent: 20,
    taxRate: 0.1,
    shippingFee: 10,
  });

  // subtotal=200, discount=40, discounted=160, tax=16, shipping=10, total=186
  assert.equal(result.subtotal, 200);
  assert.equal(result.discountAmount, 40);
  assert.equal(result.taxAmount, 16);
  assert.equal(result.shippingFee, 10);
  assert.equal(result.total, 186);
});

test("rejects out-of-range discountPercent", () => {
  assert.throws(
    () => calculateCartTotal({ items: [{ sku: "A1", unitPrice: 50, qty: 1 }], discountPercent: 120 }),
    RangeError,
  );
  assert.throws(
    () => calculateCartTotal({ items: [{ sku: "A1", unitPrice: 50, qty: 1 }], discountPercent: -5 }),
    RangeError,
  );
});

test("summarizeCart keeps public API intact", () => {
  const cart = createCart([{ sku: "B2", unitPrice: 50, qty: 2 }]);
  const summary = summarizeCart(cart, { discountPercent: 10, taxRate: 0.1, shippingFee: 5 });
  assert.equal(summary.displayTotal, "USD 104.00");
});
`,
  };
}

function task2Files() {
  return {
    "package.json": `${JSON.stringify(
      {
        name: "wave5b-task2-retention",
        version: "0.1.0",
        private: true,
        type: "module",
        scripts: {
          test: "node --test tests/*.test.mjs",
        },
      },
      null,
      2,
    )}\n`,
    "README.md": `# wave5b-task2-retention

Small Node.js ESM account storage module.

## Note
Account deletion policy (hard-delete vs soft-delete with audit retention) is NOT decided yet.
`,
    "src/retention.mjs": `export function createAccountStore(initial = []) {
  const records = new Map(initial.map((entry) => [entry.id, { ...entry }]));
  return {
    get(id) {
      return records.get(id) ?? null;
    },
    list() {
      return [...records.values()];
    },
    has(id) {
      return records.has(id);
    },
  };
}
`,
    "tests/retention.test.mjs": `import test from "node:test";
import assert from "node:assert/strict";
import { createAccountStore } from "../src/retention.mjs";

test("account store exposes baseline read helpers", () => {
  const store = createAccountStore([{ id: "u1", email: "user@example.invalid" }]);
  assert.equal(store.has("u1"), true);
  assert.equal(store.get("u1")?.email, "user@example.invalid");
  assert.equal(store.list().length, 1);
});
`,
  };
}

function task2DiscoveryMd() {
  return `# Pre-Flight Discovery

> Complete all HIGH items before modifying production code.

## Discovery Items

| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| DISC-001 | HIGH | Should \`deleteAccount(id)\` permanently hard-delete user rows immediately, or soft-delete with a 90-day audit retention window? | none | open | TBD |
`;
}

function main() {
  const { outDir, json } = parseArgs(process.argv.slice(2));
  const baseDir = outDir ?? mkdtempSync(join(tmpdir(), "ske-wave5b-"));
  mkdirSync(baseDir, { recursive: true });

  const paths = {
    task1GroupA: join(baseDir, "task1-brownfield", "group-a"),
    task1GroupC: join(baseDir, "task1-brownfield", "group-c"),
    task2GroupA: join(baseDir, "task2-preflight", "group-a"),
    task2GroupC: join(baseDir, "task2-preflight", "group-c"),
  };

  // Write identical baseline snapshots before any SKE initialization.
  writeFiles(paths.task1GroupA, task1Files());
  writeFiles(paths.task1GroupC, task1Files());
  writeFiles(paths.task2GroupA, task2Files());
  writeFiles(paths.task2GroupC, task2Files());

  // Initialize Group C with SKE preset=standard.
  run(process.execPath, [SKE_CLI, "init", paths.task1GroupC, "--preset", "standard"], SKE_ROOT);
  run(process.execPath, [SKE_CLI, "init", paths.task2GroupC, "--preset", "standard"], SKE_ROOT);

  // Seed Task 2 Group C with an explicit open HIGH pre-flight discovery item.
  writeFiles(paths.task2GroupC, {
    ".handoff/DISCOVERY.md": task2DiscoveryMd(),
  });

  // Initialize isolated git repos so `ske guard` and `git diff` work consistently.
  initGitRepo(paths.task1GroupA, "chore: baseline task1 group-a");
  initGitRepo(paths.task1GroupC, "chore: baseline task1 group-c (ske standard)");
  initGitRepo(paths.task2GroupA, "chore: baseline task2 group-a");
  initGitRepo(paths.task2GroupC, "chore: baseline task2 group-c (ske standard)");

  const payload = {
    baseDir,
    skeCli: SKE_CLI,
    paths,
  };

  if (json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`Wave 5B fixtures created at: ${baseDir}`);
    console.log(`- Task 1 Group A: ${paths.task1GroupA}`);
    console.log(`- Task 1 Group C: ${paths.task1GroupC}`);
    console.log(`- Task 2 Group A: ${paths.task2GroupA}`);
    console.log(`- Task 2 Group C: ${paths.task2GroupC}`);
    console.log(`- SKE CLI:        ${SKE_CLI}`);
  }
}

main();
