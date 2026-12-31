// Isolated CLI command handler for `ske hooks` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { spawnSync } from "node:child_process";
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

  log(`hooks: env node=${hasNode ? "ok" : "missing"} sh=${hasSh ? "ok" : "missing"} gitleaks=${hasGitleaks ? "ok" : "missing"}`);

  if (!hasNode) {
    warn("hooks: WARNING: 'node' not found on PATH; hooks/pre-commit requires 'node' (or 'gitleaks') to scan staged commits.");
  }
  if (!hasSh) {
    if (platform === "win32") {
      warn(
        "hooks: WARNING: POSIX 'sh' not found on PATH. hooks/pre-commit delegates to scripts/commands/pre-commit-runner.mjs; on Windows PowerShell, install Git for Windows (Git Bash) and ensure sh.exe is on PATH for automatic git hooks, or run 'node scripts/commands/pre-commit-runner.mjs' directly before committing.",
      );
    } else {
      warn("hooks: WARNING: POSIX 'sh' not found on PATH; hooks/pre-commit requires 'sh' to execute (or run 'node scripts/commands/pre-commit-runner.mjs' directly).");
    }
  }
  if (!hasGitleaks) {
    warn(
      `hooks: WARNING: 'gitleaks' not found on PATH; pre-commit scans will fall back to node-regex-fallback (narrower rule coverage and skips binary/oversized > 512 KB files). ${GITLEAKS_INSTALL_HINT} Set SKE_STRICT_PRECOMMIT=1 to block commits when gitleaks is missing.`,
    );
  }

  return { hasNode, hasSh, hasGitleaks };
}

export function runHooks(root, install, { probe = probeCommand, platform = process.platform, log = console.log, warn = console.warn, error = console.error } = {}) {
  if (install) {
    const r = spawnSync("git", ["config", "core.hooksPath", "hooks"], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) {
      error("hooks: git config failed (is this a git repo?)");
      return 2;
    }
    log("hooks: installed core.hooksPath=hooks");
  }
  const r = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  log(`hooks: core.hooksPath=${(r.stdout ?? "").trim() || "(unset)"}`);
  diagnoseHookEnvironment({ probe, platform, log, warn });
  return 0;
}
