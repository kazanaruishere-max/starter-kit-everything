#!/usr/bin/env node
// Cross-OS Node runner for SKE pre-commit secret scanning (Windows/macOS/Linux).
// Mirrors hooks/pre-commit fail-closed semantics with zero runtime dependencies.

import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKE_BIN = join(HERE, "..", "ske.mjs");

function defaultProbeGitleaks(env) {
  const res = spawnSync("gitleaks", ["version"], { encoding: "utf8", stdio: "ignore", env });
  return res.status === 0;
}

export function isStrictPrecommit(env = process.env) {
  return env.SKE_STRICT_PRECOMMIT === "1" || env.CI === "true" || env.CI === "1";
}

export function runPreCommitHook({
  cwd = process.cwd(),
  env = process.env,
  hasGitleaks = null,
  spawn = spawnSync,
  skeBin = SKE_BIN,
  error = console.error,
} = {}) {
  const strict = isStrictPrecommit(env);
  const gitleaksOk = hasGitleaks !== null ? Boolean(hasGitleaks) : defaultProbeGitleaks(env);

  if (gitleaksOk) {
    const res = spawn("gitleaks", ["git", "--pre-commit", "--redact", "--staged", "--no-banner"], {
      cwd,
      env,
      stdio: "inherit",
    });
    return res.status ?? 1;
  }

  if (strict) {
    error("ERROR: gitleaks is required in strict/CI mode (SKE_STRICT_PRECOMMIT=1 or CI=true). Commit blocked.");
    return 1;
  }

  error("WARNING: gitleaks not installed; falling back to Node regex scanner (narrower rule coverage).");
  const res = spawn(process.execPath, [skeBin, "secret-scan", "--staged"], {
    cwd,
    env,
    stdio: "inherit",
  });
  return res.status ?? 1;
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  process.exitCode = runPreCommitHook();
}
