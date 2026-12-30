// Isolated CLI command handler for `ske review` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { buildReviewBundle, formatReviewSummary, writeReviewBundleAtomic } from "../review-bundle.mjs";

export function parseReviewArgs(args) {
  let diffSpec = null;
  let hasDiff = false;
  let maxBytes = undefined;
  let outputPath = null;
  let reviewId = null;
  const evidencePaths = [];
  const asJson = args.includes("--json");
  const failOnSecret = args.includes("--fail-on-secret");

  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i];
    if (tok === "--json" || tok === "--fail-on-secret") continue;
    if (tok === "--root") {
      if (i + 1 >= args.length) return { ok: false, error: "Option '--root' requires a value." };
      i += 1;
      continue;
    }
    if (tok.startsWith("--root=")) continue;
    if (tok === "--diff") {
      hasDiff = true;
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--") && next !== "-h") {
        // Allow negative single-dash refs like '-foo' to pass into parseDiffSpec so they are explicitly rejected as option injection.
        diffSpec = next;
        i += 1;
      } else {
        diffSpec = "";
      }
      continue;
    }
    if (tok.startsWith("--diff=")) {
      hasDiff = true;
      diffSpec = tok.slice("--diff=".length);
      continue;
    }
    if (tok === "--output") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--output' requires a path." };
      outputPath = args[++i];
      continue;
    }
    if (tok.startsWith("--output=")) {
      outputPath = tok.slice("--output=".length);
      if (!outputPath.trim()) return { ok: false, error: "Option '--output' requires a path." };
      continue;
    }
    if (tok === "--max-bytes") {
      if (i + 1 >= args.length) return { ok: false, error: "Option '--max-bytes' requires a positive integer." };
      maxBytes = args[++i];
      continue;
    }
    if (tok.startsWith("--max-bytes=")) {
      maxBytes = tok.slice("--max-bytes=".length);
      continue;
    }
    if (tok === "--evidence") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--evidence' requires a path." };
      evidencePaths.push(args[++i]);
      continue;
    }
    if (tok.startsWith("--evidence=")) {
      const val = tok.slice("--evidence=".length);
      if (!val.trim()) return { ok: false, error: "Option '--evidence' requires a path." };
      evidencePaths.push(val);
      continue;
    }
    if (tok === "--review-id") {
      if (i + 1 >= args.length || !args[i + 1].trim()) return { ok: false, error: "Option '--review-id' requires a value." };
      reviewId = args[++i];
      continue;
    }
    if (tok.startsWith("--review-id=")) {
      reviewId = tok.slice("--review-id=".length);
      if (!reviewId.trim()) return { ok: false, error: "Option '--review-id' requires a value." };
      continue;
    }
  }

  return { ok: true, hasDiff, diffSpec, maxBytes, outputPath, reviewId, evidencePaths, asJson, failOnSecret };
}

export function runReviewCli(args, defaultRoot, { extractRootArg } = {}) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--diff", "--output", "--max-bytes", "--evidence", "--review-id"]);
  if (!rootRes.ok) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: rootRes.error }, null, 2));
    else console.error(`review ERROR: ${rootRes.error}`);
    return 2;
  }
  const parsed = parseReviewArgs(args);
  if (!parsed.ok) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: parsed.error }, null, 2));
    else console.error(`review ERROR: ${parsed.error}`);
    return 2;
  }
  if (!parsed.hasDiff) {
    const msg = "Missing required flag '--diff'. Run 'ske review --help' for usage.";
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`review ERROR: ${msg}`);
    return 2;
  }

  const result = buildReviewBundle(rootRes.root, {
    diffSpec: parsed.diffSpec,
    maxBytes: parsed.maxBytes,
    evidencePaths: parsed.evidencePaths,
    reviewId: parsed.reviewId,
    failOnSecret: parsed.failOnSecret,
  });

  if (!result.ok) {
    if (asJson) {
      console.log(JSON.stringify({
        ok: false,
        error: result.error,
        ...(result.secretScan ? { secretScan: result.secretScan } : {}),
        ...(result.limitations ? { limitations: result.limitations } : {}),
      }, null, 2));
    } else {
      console.error(`review ERROR: ${result.error}`);
    }
    return result.exitCode;
  }

  if (parsed.outputPath) {
    const writeRes = writeReviewBundleAtomic(rootRes.root, parsed.outputPath, `${result.json}\n`);
    if (!writeRes.ok) {
      const msg = `Cannot write --output '${parsed.outputPath}': ${writeRes.error}`;
      if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      else console.error(`review ERROR: ${msg}`);
      return 2;
    }
    if (asJson) {
      console.log(JSON.stringify({
        ok: true,
        output: writeRes.relPath,
        reviewId: result.bundle.reviewId,
        contentHash: result.bundle.contentHash,
        headCommit: result.bundle.headCommit,
        targetMode: result.bundle.targetMode,
        diffSpec: result.bundle.diffSpec,
        byteSize: result.bundle.byteSize,
        estimatedTokens: result.bundle.estimatedTokens,
        secretScan: result.bundle.secretScan,
        changeSummary: result.bundle.changeSummary,
        limitationsCount: result.bundle.limitations.length,
      }, null, 2));
    } else {
      console.log(formatReviewSummary(result.bundle, writeRes.relPath));
    }
    return 0;
  }

  // Without --output, emit the deterministic JSON bundle directly on stdout.
  console.log(result.json);
  return 0;
}
