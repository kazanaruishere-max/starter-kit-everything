// Isolated Git Worktree E2E Runner (Node >=18, ESM, zero runtime dependencies).
// Runs repo E2E commands inside a detached temporary git worktree under os.tmpdir()
// and guarantees cleanup on PASS, FAIL, or TIMEOUT.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { spawn, spawnSync } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 120_000;
const TAIL_MAX_CHARS = 4000;

function tail(str, max = TAIL_MAX_CHARS) {
  if (!str) return "";
  return str.length <= max ? str : str.slice(-max);
}

function runGit(cwd, args) {
  return spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

function detectDefaultCommand(root) {
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    const scripts = pkg.scripts ?? {};
    if (typeof scripts["test:e2e"] === "string" && scripts["test:e2e"].trim()) {
      return "npm run test:e2e";
    }
    if (typeof scripts.test === "string" && scripts.test.trim()) {
      return "npm test";
    }
  } catch {
    return null;
  }
  return null;
}

function killProcessTree(child) {
  if (!child?.pid) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // Process already exited.
    }
  }
}

function normalizePathForCompare(p) {
  return resolve(p).replace(/\\/g, "/").toLowerCase();
}

function cleanupWorktree(absRoot, wtDir) {
  runGit(absRoot, ["worktree", "remove", "--force", wtDir]);
  if (existsSync(wtDir)) {
    try {
      rmSync(wtDir, { recursive: true, force: true });
    } catch {
      // Checked below via existsSync + worktree list.
    }
  }
  runGit(absRoot, ["worktree", "prune"]);

  const dirGone = !existsSync(wtDir);
  const targetNorm = normalizePathForCompare(wtDir);
  const list = runGit(absRoot, ["worktree", "list", "--porcelain"]);
  let stillListed = false;
  if (list.status === 0) {
    for (const line of list.stdout.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) {
        const listedPath = line.slice("worktree ".length).trim();
        if (normalizePathForCompare(listedPath) === targetNorm) {
          stillListed = true;
          break;
        }
      }
    }
  }
  return dirGone && !stillListed;
}

function execWithTimeout(command, cwd, timeoutMs) {
  return new Promise((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code, timedOut, stdout, stderr });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
      // Fallback settle in case streams keep open briefly on Windows.
      setTimeout(() => finish(1), 250);
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (stdout.length > TAIL_MAX_CHARS * 4) stdout = stdout.slice(-TAIL_MAX_CHARS * 2);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > TAIL_MAX_CHARS * 4) stderr = stderr.slice(-TAIL_MAX_CHARS * 2);
    });

    child.on("error", (err) => {
      stderr += `\n${err.message}`;
      finish(1);
    });

    child.on("close", (code) => {
      finish(typeof code === "number" ? code : 1);
    });
  });
}

export async function runE2e(root, { cmd, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const absRoot = resolve(root);
  const timeout = Number(timeoutMs);
  if (!Number.isInteger(timeout) || timeout <= 0) {
    return {
      ok: false,
      status: "FAIL",
      exitCode: 2,
      durationMs: 0,
      timeoutMs: timeout,
      commitSha: null,
      branch: null,
      command: cmd ?? null,
      worktreeCleaned: true,
      stdoutTail: "",
      stderrTail: "",
      error: `Invalid timeoutMs '${String(timeoutMs)}': must be a positive integer.`,
    };
  }

  const top = runGit(absRoot, ["rev-parse", "--is-inside-work-tree"]);
  if (top.status !== 0 || top.stdout.trim() !== "true") {
    return {
      ok: false,
      status: "FAIL",
      exitCode: 1,
      durationMs: 0,
      timeoutMs: timeout,
      commitSha: null,
      branch: null,
      command: cmd ?? null,
      worktreeCleaned: true,
      stdoutTail: "",
      stderrTail: "",
      error: `Not a git repository: ${absRoot}`,
    };
  }

  const headRes = runGit(absRoot, ["rev-parse", "HEAD"]);
  if (headRes.status !== 0 || !/^[0-9a-f]{7,40}$/.test(headRes.stdout.trim())) {
    return {
      ok: false,
      status: "FAIL",
      exitCode: 1,
      durationMs: 0,
      timeoutMs: timeout,
      commitSha: null,
      branch: null,
      command: cmd ?? null,
      worktreeCleaned: true,
      stdoutTail: "",
      stderrTail: "",
      error: "Repository has no valid HEAD commit to create an isolated worktree.",
    };
  }

  const commitSha = headRes.stdout.trim();
  const branchRes = runGit(absRoot, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = branchRes.status === 0 ? branchRes.stdout.trim() : null;

  const command = (typeof cmd === "string" && cmd.trim()) ? cmd.trim() : detectDefaultCommand(absRoot);
  if (!command) {
    return {
      ok: false,
      status: "FAIL",
      exitCode: 2,
      durationMs: 0,
      timeoutMs: timeout,
      commitSha,
      branch,
      command: null,
      worktreeCleaned: true,
      stdoutTail: "",
      stderrTail: "",
      error: "No E2E command provided (--cmd) and no test:e2e/test script found in package.json.",
    };
  }

  const wtDir = join(tmpdir(), `ske-e2e-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`);
  let worktreeAdded = false;
  let worktreeCleaned = true;
  let result = null;
  const start = performance.now();

  try {
    const addRes = runGit(absRoot, ["worktree", "add", "--detach", wtDir, commitSha]);
    if (addRes.status !== 0) {
      result = {
        ok: false,
        status: "FAIL",
        exitCode: 1,
        durationMs: Math.round(performance.now() - start),
        timeoutMs: timeout,
        commitSha,
        branch,
        command,
        worktreeCleaned: true,
        stdoutTail: tail(addRes.stdout),
        stderrTail: tail(addRes.stderr),
        error: `Failed to create temporary worktree: ${addRes.stderr.trim()}`,
      };
      return result;
    }
    worktreeAdded = true;

    const { code, timedOut, stdout, stderr } = await execWithTimeout(command, wtDir, timeout);
    const durationMs = Math.round(performance.now() - start);
    const status = timedOut ? "TIMEOUT" : code === 0 ? "PASS" : "FAIL";
    const exitCode = timedOut ? 1 : code === 0 ? 0 : (code || 1);

    result = {
      ok: status === "PASS",
      status,
      exitCode,
      durationMs,
      timeoutMs: timeout,
      commitSha,
      branch,
      command,
      worktreeCleaned: true,
      stdoutTail: tail(stdout),
      stderrTail: tail(stderr),
    };
  } finally {
    if (worktreeAdded) {
      worktreeCleaned = cleanupWorktree(absRoot, wtDir);
    }
  }

  return { ...result, worktreeCleaned };
}

export function formatE2eReport(result) {
  const lines = [];
  lines.push(`e2e: status=${result.status} exitCode=${result.exitCode} duration=${result.durationMs}ms worktreeCleaned=${result.worktreeCleaned}`);
  lines.push(`e2e: commit=${result.commitSha ? result.commitSha.slice(0, 7) : "none"} branch=${result.branch ?? "none"}`);
  lines.push(`e2e: command=${result.command ?? "(none)"}`);
  if (result.error) lines.push(`e2e: error=${result.error}`);
  if (result.stdoutTail) {
    lines.push("--- stdout (tail) ---");
    lines.push(result.stdoutTail.trimEnd());
  }
  if (result.stderrTail) {
    lines.push("--- stderr (tail) ---");
    lines.push(result.stderrTail.trimEnd());
  }
  return lines.join("\n");
}
