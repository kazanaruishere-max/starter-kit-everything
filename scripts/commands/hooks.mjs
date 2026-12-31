// Isolated CLI command handler for `ske hooks` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { spawnSync } from "node:child_process";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { GITLEAKS_INSTALL_HINT } from "./secret-scan.mjs";

export function probeCommand(cmd, args) {
  try {
    const res = spawnSync(cmd, args, { encoding: "utf8", stdio: "ignore" });
    return res.status === 0;
  } catch {
    return false;
  }
}

export function diagnoseHookEnvironment({
  probe = probeCommand,
  platform = process.platform,
  log = console.log,
  warn = console.warn,
} = {}) {
  const hasNode = Boolean(probe("node", ["--version"]));
  const hasSh = Boolean(probe("sh", ["-c", "exit 0"]));
  const hasGitleaks = Boolean(probe("gitleaks", ["version"]));
  const warnings = [];

  log(`hooks: env node=${hasNode ? "ok" : "missing"} sh=${hasSh ? "ok" : "missing"} gitleaks=${hasGitleaks ? "ok" : "missing"}`);

  if (!hasNode) {
    const msg = "hooks: WARNING: 'node' not found on PATH; hooks/pre-commit requires 'node' (or 'gitleaks') to scan staged commits.";
    warnings.push(msg);
    warn(msg);
  }
  if (!hasSh) {
    const msg = platform === "win32"
      ? "hooks: WARNING: POSIX 'sh' not found on PATH. hooks/pre-commit delegates to scripts/commands/pre-commit-runner.mjs; on Windows PowerShell, install Git for Windows (Git Bash) and ensure sh.exe is on PATH for automatic git hooks, or run 'node scripts/commands/pre-commit-runner.mjs' directly before committing."
      : "hooks: WARNING: POSIX 'sh' not found on PATH; hooks/pre-commit requires 'sh' to execute (or run 'node scripts/commands/pre-commit-runner.mjs' directly).";
    warnings.push(msg);
    warn(msg);
  }
  if (!hasGitleaks) {
    const msg = `hooks: WARNING: 'gitleaks' not found on PATH; pre-commit scans will fall back to node-regex-fallback (narrower rule coverage and skips binary/oversized > 512 KB files). ${GITLEAKS_INSTALL_HINT} Set SKE_STRICT_PRECOMMIT=1 to block commits when gitleaks is missing.`;
    warnings.push(msg);
    warn(msg);
  }

  return { hasNode, hasSh, hasGitleaks, warnings };
}

export function runHooks(
  root,
  install,
  {
    asJson = false,
    probe = probeCommand,
    platform = process.platform,
    log = console.log,
    warn = console.warn,
    error = console.error,
  } = {},
) {
  const outLog = asJson ? () => {} : log;
  const outWarn = asJson ? () => {} : warn;
  const outErr = asJson ? () => {} : error;
  let installed = false;

  if (install) {
    const r = spawnSync("git", ["config", "core.hooksPath", "hooks"], {
      cwd: root,
      stdio: asJson ? "ignore" : "inherit",
    });
    if (r.status !== 0) {
      const msg = "hooks: git config failed (is this a git repo?)";
      if (asJson) {
        emitJsonError("HOOKS_GIT_CONFIG_FAILED", msg, { installed: false });
      } else {
        outErr(msg);
      }
      return 2;
    }
    installed = true;
    outLog("hooks: installed core.hooksPath=hooks");
  }
  const r = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  const coreHooksPath = (r.stdout ?? "").trim() || null;
  outLog(`hooks: core.hooksPath=${coreHooksPath || "(unset)"}`);
  const env = diagnoseHookEnvironment({ probe, platform, log: outLog, warn: outWarn });

  if (asJson) {
    emitJsonResult({
      ok: true,
      schemaVersion: 1,
      readOnly: !install,
      installed,
      coreHooksPath,
      env: {
        node: env.hasNode,
        sh: env.hasSh,
        gitleaks: env.hasGitleaks,
      },
      warnings: env.warnings,
      errors: [],
    });
  }
  return 0;
}
