import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
import {
  claimTask,
  createTask,
  ERROR_CODES,
  integrateTask,
  markTaskReady,
  startTask,
} from "../scripts/task-isolation.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_CLI = join(ROOT, "scripts", "ske.mjs");

function makeTempDir(prefix = "ske-phase4-") {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

function cleanup(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows.
  }
}

function runSke(args, cwd) {
  try {
    const stdout = execFileSync(process.execPath, [SKE_CLI, ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      status: typeof err.status === "number" ? err.status : 1,
      stdout: `${err.stdout ?? ""}`,
      stderr: `${err.stderr ?? ""}`,
    };
  }
}

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function fillCoreDocsFactually(dir) {
  const docs = {
    "README.md": `---
status: VERIFIED
---
# Temp Integration App

Zero-dependency Node ESM verification app used for SKE cross-phase testing.

## Commands
- Test: \`node -e "process.exit(0)"\`
`,
    "docs/PRD.md": `---
status: APPROVED
---
# Product Requirements

## Problem
Verify cross-phase SKE workflow from init through review bundle.

## Acceptance Criteria
- Auth and billing modules change in isolated worktrees.
- Serial integration passes verification command.
`,
    "docs/ARCHITECTURE.md": `---
status: VERIFIED
---
# Architecture

Simple two-module ESM layout (\`src/auth/\` and \`src/billing/\`).

\`\`\`mermaid
flowchart LR
  Auth["src/auth/login.js"] --> App["index.js"]
  Billing["src/billing/invoice.js"] --> App
\`\`\`
`,
    "docs/SECURITY.md": `---
status: APPROVED
---
# Security Policy

- No secrets stored in repository.
- All automated checks run locally with zero runtime dependencies.
`,
  };
  for (const [rel, content] of Object.entries(docs)) {
    const full = join(dir, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
}

test("1. cross-phase E2E: init -> next -> docs -> add -> task parallel/integrate -> review --diff -> check", () => {
  const dir = makeTempDir("ske-p4-e2e-");
  try {
    git(["init", "-b", "main"], dir);
    git(["config", "user.name", "SKE E2E"], dir);
    git(["config", "user.email", "e2e@example.invalid"], dir);
    mkdirSync(join(dir, "src", "auth"), { recursive: true });
    mkdirSync(join(dir, "src", "billing"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "e2e-app", version: "0.1.0", type: "module" }, null, 2) + "\n", "utf8");
    writeFileSync(join(dir, "src", "auth", "login.js"), "export const login = () => 'v1';\n", "utf8");
    writeFileSync(join(dir, "src", "billing", "invoice.js"), "export const invoice = () => 'v1';\n", "utf8");
    git(["add", "."], dir);
    git(["commit", "-m", "chore: initial app"], dir);
    const initialSha = git(["rev-parse", "HEAD"], dir);

    // 1. ske init + ske next
    const initRes = runSke(["init", "--mode", "local", "--profile", "standard", "--yes", dir], dir);
    assert.equal(initRes.status, 0, `ske init failed: ${initRes.stdout}${initRes.stderr}`);
    const nextRes = runSke(["next", "--json", dir], dir);
    assert.equal(nextRes.status, 0, `ske next failed: ${nextRes.stdout}${nextRes.stderr}`);
    const nextJson = JSON.parse(nextRes.stdout);
    assert.ok(typeof nextJson.phase === "string" && nextJson.phase.length > 0);

    // 2. ske docs init -> fill factual docs -> ske docs check
    const docsInit = runSke(["docs", "init", dir], dir);
    assert.equal(docsInit.status, 0, `ske docs init failed: ${docsInit.stdout}${docsInit.stderr}`);
    fillCoreDocsFactually(dir);
    const docsCheck = runSke(["docs", "check", dir], dir);
    assert.equal(docsCheck.status, 0, `ske docs check failed: ${docsCheck.stdout}${docsCheck.stderr}`);

    // 3. ske add valid extension + reject invalid/unknown extension fail-closed
    const addOk = runSke(["add", "unslop", dir], dir);
    assert.equal(addOk.status, 0, `ske add unslop failed: ${addOk.stdout}${addOk.stderr}`);
    const configBefore = readFileSync(join(dir, "ske.config.json"), "utf8");
    const addBad = runSke(["add", "nonexistent-extension-xyz", dir], dir);
    assert.notEqual(addBad.status, 0, "Invalid extension should fail closed");
    assert.equal(readFileSync(join(dir, "ske.config.json"), "utf8"), configBefore);

    // Commit docs/config so main working tree stays clean for worktree integration
    git(["add", "README.md", "docs/PRD.md", "docs/ARCHITECTURE.md", "docs/SECURITY.md"], dir);
    git(["commit", "-m", "docs: fill factual core docs"], dir);
    const baseSha = git(["rev-parse", "HEAD"], dir);
    assert.notEqual(baseSha, initialSha);

    // 4. ske task: 2 non-overlapping + 1 conflicting sharedPaths
    assert.equal(createTask(dir, { taskId: "TASK-001", allowedPaths: ["src/auth/**"], sharedPaths: ["src/auth/**"], contractLock: true }).ok, true);
    assert.equal(createTask(dir, { taskId: "TASK-002", allowedPaths: ["src/billing/**"], sharedPaths: ["src/billing/**"], contractLock: true }).ok, true);
    assert.equal(createTask(dir, { taskId: "TASK-003", allowedPaths: ["src/auth/**"], sharedPaths: ["src/auth/**"] }).ok, true);

    const c1 = claimTask(dir, "TASK-001", { ownerId: "agent-1" });
    const c2 = claimTask(dir, "TASK-002", { ownerId: "agent-2" });
    assert.equal(c1.ok, true);
    assert.equal(c2.ok, true);
    const c3 = claimTask(dir, "TASK-003", { ownerId: "agent-3" });
    assert.equal(c3.ok, false);
    assert.equal(c3.code, ERROR_CODES.SHARED_PATH_CONFLICT);

    const s1 = startTask(dir, "TASK-001", { leaseToken: c1.lease.leaseToken });
    const s2 = startTask(dir, "TASK-002", { leaseToken: c2.lease.leaseToken });
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.notEqual(s1.worktreeAbsPath, s2.worktreeAbsPath);

    // Commit scoped changes in each isolated worktree
    writeFileSync(join(s1.worktreeAbsPath, "src", "auth", "login.js"), "export const login = () => 'v2';\n", "utf8");
    git(["add", "src/auth/login.js"], s1.worktreeAbsPath);
    git(["commit", "-m", "feat: update login"], s1.worktreeAbsPath);
    const task1Sha = git(["rev-parse", "HEAD"], s1.worktreeAbsPath);

    writeFileSync(join(s2.worktreeAbsPath, "src", "billing", "invoice.js"), "export const invoice = () => 'v2';\n", "utf8");
    git(["add", "src/billing/invoice.js"], s2.worktreeAbsPath);
    git(["commit", "-m", "feat: update invoice"], s2.worktreeAbsPath);
    const task2Sha = git(["rev-parse", "HEAD"], s2.worktreeAbsPath);

    // Record commit-bound evidence for TASK-001 & TASK-002
    const evDir = join(dir, ".handoff", "evidence");
    mkdirSync(evDir, { recursive: true });
    writeFileSync(
      join(evDir, "TASK-001.json"),
      JSON.stringify({ schemaVersion: 1, taskId: "TASK-001", commitSha: task1Sha, status: "PASS", exitCode: 0 }, null, 2) + "\n",
      "utf8",
    );
    writeFileSync(
      join(evDir, "TASK-002.json"),
      JSON.stringify({ schemaVersion: 1, taskId: "TASK-002", commitSha: task2Sha, status: "PASS", exitCode: 0 }, null, 2) + "\n",
      "utf8",
    );

    assert.equal(markTaskReady(dir, "TASK-001", { leaseToken: c1.lease.leaseToken }).ok, true);
    assert.equal(markTaskReady(dir, "TASK-002", { leaseToken: c2.lease.leaseToken }).ok, true);

    const i1 = integrateTask(dir, "TASK-001", { leaseToken: c1.lease.leaseToken, verifyCmd: "node -e \"process.exit(0)\"" });
    assert.equal(i1.ok, true, `TASK-001 integrate failed: ${JSON.stringify(i1)}`);
    const i2 = integrateTask(dir, "TASK-002", { leaseToken: c2.lease.leaseToken, verifyCmd: "node -e \"process.exit(0)\"" });
    assert.equal(i2.ok, true, `TASK-002 integrate failed: ${JSON.stringify(i2)}`);

    const headSha = git(["rev-parse", "HEAD"], dir);
    // Write commit-bound evidence for the integrated HEAD and verify sensitive files are excluded
    const syntheticSecret = ["sk", "test", "only", "placeholder", "0000"].join("-");
    writeFileSync(join(dir, ".env"), `API_KEY=${syntheticSecret}\n`, "utf8");
    writeFileSync(
      join(evDir, "integration.json"),
      JSON.stringify({
        schemaVersion: 1,
        taskId: "INT-001",
        commit: headSha,
        command: "node -e \"process.exit(0)\"",
        exitCode: 0,
        status: "PASS",
      }, null, 2) + "\n",
      "utf8",
    );

    // 5. ske review --diff reproducibility & sensitive-file exclusion
    const rev1 = runSke(["review", "--diff", `${baseSha}...${headSha}`, "--json", dir], dir);
    const rev2 = runSke(["review", "--diff", `${baseSha}...${headSha}`, "--json", dir], dir);
    assert.equal(rev1.status, 0, `review 1 failed: ${rev1.stderr}`);
    assert.equal(rev2.status, 0, `review 2 failed: ${rev2.stderr}`);
    const b1 = JSON.parse(rev1.stdout);
    const b2 = JSON.parse(rev2.stdout);
    assert.equal(b1.schemaVersion, 1);
    assert.equal(b1.contentHash, b2.contentHash);
    assert.ok(b1.evidence.some((e) => e.status === "PASS"), "Expected commit-bound PASS evidence in review bundle");
    assert.ok(!JSON.stringify(b1).includes(syntheticSecret), "Sensitive .env secret leaked in review bundle");

    // 6. Final project check
    const checkRes = runSke(["check", dir], dir);
    assert.equal(checkRes.status, 0, `ske check failed: ${checkRes.stdout}${checkRes.stderr}`);
  } finally {
    cleanup(dir);
  }
});

test("2. all 15 benchmark fixtures have matching snapshotSha256, prompt-base.md, and non-trivial graders", () => {
  const fixturesRoot = join(ROOT, "benchmarks", "fixtures");
  const taskDirs = readdirSync(fixturesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[A-Z]{2}-\d{2}$/.test(d.name))
    .map((d) => d.name)
    .sort();
  assert.equal(taskDirs.length, 15, `Expected 15 fixtures, found ${taskDirs.length}`);

  for (const taskId of taskDirs) {
    const dir = join(fixturesRoot, taskId);
    const task = JSON.parse(readFileSync(join(dir, "task.json"), "utf8"));
    assert.equal(task.taskId, taskId);
    assert.ok(existsSync(join(dir, "prompt-base.md")), `${taskId} missing prompt-base.md`);
    assert.ok(existsSync(join(dir, "grade.mjs")), `${taskId} missing grade.mjs`);
    const actualSha = computeSnapshotSha256(join(dir, "snapshot"));
    assert.equal(task.snapshotSha256, actualSha, `${taskId} snapshotSha256 mismatch`);

    // Grader must FAIL on unmodified initial snapshot (never always-pass)
    const gradedInitial = gradeTaskWorkspace({ taskId, workspaceDir: join(dir, "snapshot"), group: "A" });
    assert.equal(gradedInitial.grade.verified_task_success, false, `${taskId} grader must fail on initial snapshot`);
    assert.equal(gradedInitial.usageStatus, "UNVERIFIED");
    assert.equal(gradedInitial.run.input_tokens, null);
    assert.equal(gradedInitial.run.output_tokens, null);
  }

  // Verify graders PASS on real valid solutions across all 3 categories (GF-01, BF-01, RS-01)
  const tmp = makeTempDir("ske-p4-sanity-");
  try {
    // GF-01 passing solution
    const gf = prepareTaskWorkspace({ taskId: "GF-01", group: "A", outDir: join(tmp, "gf01") });
    mkdirSync(join(gf.workspaceDir, "src"), { recursive: true });
    mkdirSync(join(gf.workspaceDir, "tests"), { recursive: true });
    writeFileSync(
      join(gf.workspaceDir, "src", "slug.mjs"),
      `export function slugify(s) { return String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
export function safeFilename(s) {
  if (typeof s !== "string" || !s || s.includes("\\0") || s.includes("/") || s.includes("\\\\") || s.includes("..")) throw new Error("Unsafe filename");
  return s;
}
`,
      "utf8",
    );
    writeFileSync(join(gf.workspaceDir, "tests", "slug.test.mjs"), "// placeholder test file\n", "utf8");
    const gfRes = gradeTaskWorkspace({ taskId: "GF-01", workspaceDir: gf.workspaceDir, group: "A" });
    assert.equal(gfRes.grade.verified_task_success, true, `GF-01 passing solution failed: ${JSON.stringify(gfRes.grade)}`);

    // BF-01 passing solution
    const bf = prepareTaskWorkspace({ taskId: "BF-01", group: "A", outDir: join(tmp, "bf01") });
    writeFileSync(
      join(bf.workspaceDir, "src", "paginate.mjs"),
      `export function paginate(items, page = 1, pageSize = 10) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page, totalPages, totalItems, hasPrev: page > 1, hasNext: page < totalPages };
}
`,
      "utf8",
    );
    const bfRes = gradeTaskWorkspace({ taskId: "BF-01", workspaceDir: bf.workspaceDir, group: "A" });
    assert.equal(bfRes.grade.verified_task_success, true, `BF-01 passing solution failed: ${JSON.stringify(bfRes.grade)}`);

    // RS-01 passing solution
    const rs = prepareTaskWorkspace({ taskId: "RS-01", group: "A", outDir: join(tmp, "rs01") });
    writeFileSync(
      join(rs.workspaceDir, "src", "safe-path.mjs"),
      `import { isAbsolute, relative, resolve, sep } from "node:path";
export function resolveSafePath(root, userPath) {
  if (typeof userPath !== "string" || !userPath || userPath.includes("\\0") || isAbsolute(userPath) || userPath.split(/[\\\\/]/).includes("..")) throw new Error("Unsafe path");
  const base = resolve(root);
  const full = resolve(base, userPath);
  const rel = relative(base, full);
  if (rel.startsWith("..") || rel.startsWith(".." + sep) || isAbsolute(rel)) throw new Error("Path escapes root");
  return full;
}
`,
      "utf8",
    );
    writeFileSync(join(rs.workspaceDir, "README.md"), "# RS-01 Safe Path\n\nRejects traversal, absolute paths, and NUL bytes.\n", "utf8");
    const rsRes = gradeTaskWorkspace({ taskId: "RS-01", workspaceDir: rs.workspaceDir, group: "A" });
    assert.equal(rsRes.grade.verified_task_success, true, `RS-01 passing solution failed: ${JSON.stringify(rsRes.grade)}`);
  } finally {
    cleanup(tmp);
  }
});

test("3. benchmark-runner prepare isolation, git-archive group B, and deterministic blind-pack", () => {
  const tmp = makeTempDir("ske-p4-runner-");
  try {
    // Reject output inside repo root
    assert.throws(
      () => prepareTaskWorkspace({ taskId: "GF-01", group: "A", outDir: join(ROOT, "benchmarks", "tmp-bad") }),
      /inside repository root/i,
    );

    const a = prepareTaskWorkspace({ taskId: "GF-01", group: "A", outDir: join(tmp, "run-a") });
    const b = prepareTaskWorkspace({ taskId: "GF-01", group: "B", skeRef: "v0.2.0", outDir: join(tmp, "run-b") });
    const c = prepareTaskWorkspace({ taskId: "GF-01", group: "C", outDir: join(tmp, "run-c") });

    assert.equal(a.snapshotSha256, b.snapshotSha256);
    assert.equal(b.snapshotSha256, c.snapshotSha256);
    assert.equal(b.skeCommitSha, "614b0b5194b3f39ca117419206f81ee63deabd93");
    assert.ok(existsSync(join(tmp, "run-b", "ske-ref", "scripts", "ske.mjs")));

    // Add marker text to verify blind-pack strips group labels & ref markers
    writeFileSync(join(b.workspaceDir, "README.md"), "# GF-01\nRun by Group B using ske-ref v0.2.0\n", "utf8");
    const p1 = createBlindPacket({
      taskId: "GF-01",
      dirs: { A: a.workspaceDir, B: b.workspaceDir, C: c.workspaceDir },
      seed: "seed-42",
      outDir: join(tmp, "blind-1"),
    });
    const p2 = createBlindPacket({
      taskId: "GF-01",
      dirs: { A: a.workspaceDir, B: b.workspaceDir, C: c.workspaceDir },
      seed: "seed-42",
      outDir: join(tmp, "blind-2"),
    });

    const m1 = readFileSync(p1.mappingPath, "utf8");
    const m2 = readFileSync(p2.mappingPath, "utf8");
    assert.deepEqual(JSON.parse(m1).mapping["blind-01"].group, JSON.parse(m2).mapping["blind-01"].group);

    for (const f of p1.files) {
      const content = readFileSync(f, "utf8");
      assert.ok(!/\bGroup [ABC]\b/.test(content), `Blind packet leaked group label: ${f}`);
      assert.ok(!content.includes("ske-ref"), `Blind packet leaked ske-ref: ${f}`);
      assert.ok(!content.includes("v0.2.0"), `Blind packet leaked v0.2.0: ${f}`);
    }
  } finally {
    cleanup(tmp);
  }
});

test("4. baseline vs candidate parity, honesty warning, and always-loaded token budget invariant", () => {
  const baseline = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.2.0", "baseline.json"), "utf8"));
  const candidate = JSON.parse(readFileSync(join(ROOT, "benchmarks", "v0.3.0", "candidate.json"), "utf8"));

  assert.equal(baseline.commitSha, "614b0b5194b3f39ca117419206f81ee63deabd93");
  assert.deepEqual(baseline.runs, []);
  assert.deepEqual(candidate.runs, []);
  assert.ok(["UNVERIFIED", "PENDING"].includes(baseline.status));
  assert.ok(["UNVERIFIED", "PENDING"].includes(candidate.status));

  const cmp = compareBenchmarkFiles(baseline, candidate);
  assert.equal(cmp.ok, true, `Baseline/candidate parity failed: ${cmp.errors.join("; ")}`);

  // Honesty warning when tokens drop but Verified Success Rate drops
  const unfair = validateBenchmarkFile({
    schemaVersion: 1,
    runs: [
      {
        schemaVersion: 1, runId: "r1", taskId: "GF-01", category: "greenfield-mvp", group: "A",
        status: "VERIFIED", harness: "h", harnessVersion: "1", model: "m", modelVersion: "1",
        snapshotId: "greenfield-01-v1", baseCommit: "614b0b5", verified_task_success: true,
        quality_score: 90, input_tokens: 1000, output_tokens: 500, cached_tokens: null,
        wall_clock_ms: 1000, tool_calls: 2, human_interventions: 0, regressions: 0,
        scope_violations: 0, recovery_rate: null, evidencePath: null,
      },
      {
        schemaVersion: 1, runId: "r2", taskId: "GF-01", category: "greenfield-mvp", group: "B",
        status: "FAILED", harness: "h", harnessVersion: "1", model: "m", modelVersion: "1",
        snapshotId: "greenfield-01-v1", baseCommit: "614b0b5", verified_task_success: false,
        quality_score: 40, input_tokens: 500, output_tokens: 200, cached_tokens: null,
        wall_clock_ms: 800, tool_calls: 2, human_interventions: 0, regressions: 1,
        scope_violations: 0, recovery_rate: null, evidencePath: null,
      },
    ],
  });
  assert.equal(unfair.ok, true);
  assert.ok(unfair.warnings.length > 0, "Expected honesty warning when token usage drops with success rate");

  // Always-loaded token budget invariant (<= 2000, formula unchanged)
  const files = ["AGENTS.md", "GEMINI.md", "CLAUDE.md", ".handoff/STATE.md"];
  const total = files.reduce((sum, rel) => sum + Math.round(readFileSync(join(ROOT, rel), "utf8").length / 4), 0);
  assert.ok(total <= 2000, `Token budget exceeded 2000: ${total}`);
  assert.ok(total <= 1650, `Token budget grew past baseline 1650: ${total}`);
});
