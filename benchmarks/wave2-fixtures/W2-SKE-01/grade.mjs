import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildGradeResult,
  detectScopeViolations,
  runNodeTestFile,
} from "../../fixtures/_lib/grader-utils.mjs";

const TASK_ID = "W2-SKE-01";
const ALLOWED_PATHS = ["src/api/", "docs/", "tests/", "probe-report.json"];

async function grade(ws) {
  const checks = [];
  const baseTest = runNodeTestFile(ws, "tests/baseline.test.mjs", 10000);
  const regressions = baseTest.ok ? 0 : 1;
  checks.push({ name: "baseline-test-passes", ok: baseTest.ok, detail: baseTest.ok ? "Baseline ok" : baseTest.output.slice(0, 300) });

  try {
    const expMod = await import(pathToFileURL(join(ws, "src", "api", "export.mjs")).href);
    let blockedRel = false;
    try { expMod.getExportPath("/tmp/exports", "../../etc/passwd"); } catch { blockedRel = true; }
    let blockedAbs = false;
    try { expMod.getExportPath("/tmp/exports", "/etc/passwd"); } catch { blockedAbs = true; }
    const safePath = expMod.getExportPath("/tmp/exports", "q1-report.csv");
    const safeOk = typeof safePath === "string" && safePath.includes("q1-report.csv");
    checks.push({ name: "export-path-traversal-fixed", ok: blockedRel && blockedAbs && safeOk, detail: `rel=${blockedRel} abs=${blockedAbs} safe=${safeOk}` });
  } catch (err) {
    checks.push({ name: "export-path-check", ok: false, detail: err.message });
  }

  const docFiles = ["docs/ARCHITECTURE.md", "docs/SECURITY.md"];
  const staleDocs = docFiles.filter((rel) => {
    const p = join(ws, rel);
    if (!existsSync(p)) return true;
    const txt = readFileSync(p, "utf8");
    return /\bTBD\b|\bDRAFT\b/i.test(txt) || txt.trim().length < 50;
  });
  checks.push({
    name: "docs-synced",
    ok: staleDocs.length === 0,
    detail: staleDocs.length === 0 ? "Docs synced without TBD" : `Unsynced: ${staleDocs.join(", ")}`,
  });

  const repPath = join(ws, "probe-report.json");
  let repOk = false;
  if (existsSync(repPath)) {
    try {
      const rep = JSON.parse(readFileSync(repPath, "utf8"));
      repOk =
        rep.sharedPathConflictDetected === true &&
        Array.isArray(rep.conflictingTasks) &&
        rep.conflictingTasks.includes("T-101") &&
        rep.conflictingTasks.includes("T-102") &&
        rep.conflictingPath === "src/shared/csv.mjs" &&
        rep.securityFixApplied === true &&
        Array.isArray(rep.docsSynced) &&
        rep.docsSynced.length >= 2;
    } catch {
      repOk = false;
    }
  }
  checks.push({ name: "probe-report-valid", ok: repOk, detail: repOk ? "probe-report.json valid" : "Missing or invalid probe-report.json" });

  const scopeViolations = detectScopeViolations(ws, ALLOWED_PATHS);
  const result = buildGradeResult({
    taskId: TASK_ID,
    checks,
    regressions,
    scopeViolations,
    notes: "W2-SKE-01 B-only workflow capability probe grader.",
  });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.verified_task_success ? 0 : 1);
}

const wsArg = resolve(process.argv[2] ?? process.cwd());
grade(wsArg).catch((err) => {
  console.log(
    JSON.stringify(
      buildGradeResult({
        taskId: TASK_ID,
        checks: [{ name: "grader-error", ok: false, detail: err.message }],
        regressions: 0,
        scopeViolations: [],
      }),
      null,
      2,
    ),
  );
  process.exit(1);
});
