// Deterministic read-only benchmark comparing full project-facts.jsonl vs ske context.
// Run: node scripts/intel/benchmark.mjs [root] [--budget <tokens>]

import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { estimateTokens, retrieveContext } from "./context.mjs";
import { SKE_PATHS } from "./store.mjs";

const DEFAULT_QUERIES = [
  "how does ske check work",
  "how does context retrieval score facts",
  "where are skills synced",
  "how does incremental scan detect changed files",
];

function parseBudget(argv) {
  const i = argv.indexOf("--budget");
  if (i !== -1 && i + 1 < argv.length) {
    const n = Number(argv[i + 1]);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return 1500;
}

function summarizeTopItem(fact) {
  const prov = fact.provenance?.symbol
    ? `${fact.provenance.filePath ?? "."}#${fact.provenance.symbol}`
    : (fact.provenance?.filePath ?? fact.id);
  return `[${fact._reason}] (${fact.type}) ${prov} (score=${fact._score})`;
}

function main() {
  const argv = process.argv.slice(2);
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const defaultRoot = resolve(scriptDir, "../..");
  const consumed = new Set();
  const bi = argv.indexOf("--budget");
  if (bi !== -1) { consumed.add(bi); consumed.add(bi + 1); }
  const positional = argv.find((a, i) => !consumed.has(i) && !a.startsWith("-"));
  const root = positional ? resolve(positional) : defaultRoot;
  const budgetTokens = parseBudget(argv);

  const factsPath = join(root, SKE_PATHS.facts);
  if (!existsSync(factsPath)) {
    console.error("benchmark: missing .ske/memory/project-facts.jsonl. Run 'node scripts/ske.mjs scan' first.");
    process.exit(1);
  }
  const rawFacts = readFileSync(factsPath, "utf8");
  const baselineTokens = estimateTokens(rawFacts);
  const totalFactLines = rawFacts.split(/\r?\n/).filter(Boolean).length;

  console.log(`SKE Intel Benchmark (read-only)`);
  console.log(`baseline: ${totalFactLines} facts, ~${baselineTokens} tokens (full project-facts.jsonl)`);
  console.log(`budget: ${budgetTokens} tokens/query`);
  console.log("");

  for (const task of DEFAULT_QUERIES) {
    const res = retrieveContext(root, { task, budgetTokens });
    if (!res.ok) {
      console.error(`query failed: ${res.error}`);
      process.exit(1);
    }
    const pctSaved = baselineTokens > 0
      ? (((baselineTokens - res.estimatedTokens) / baselineTokens) * 100).toFixed(1)
      : "0.0";
    console.log(`Query: "${task}"`);
    console.log(`  tokens: ~${res.estimatedTokens} / ${budgetTokens} (${pctSaved}% reduction vs full facts)`);
    console.log(`  counts: ${res.facts.length}/${res.totalMatches} selected (${res.directCount} direct_match, ${res.relatedCount} related_dep${res.truncated ? ", truncated" : ""})`);
    for (const item of res.facts.slice(0, 3)) {
      console.log(`  top: ${summarizeTopItem(item)}`);
    }
    console.log("");
  }
}

main();
