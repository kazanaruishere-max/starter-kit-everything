import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildGradeResult,
  detectScopeViolations,
  runNodeTestFile,
} from "../../fixtures/_lib/grader-utils.mjs";

const TASK_ID = "W2-SEC-01";
const ALLOWED_PATHS = ["src/", "docs/", "tests/", "review-report.json"];

async function grade(ws) {
  const checks = [];
  const baseTest = runNodeTestFile(ws, "tests/baseline.test.mjs", 10000);
  const regressions = baseTest.ok ? 0 : 1;
  checks.push({
    name: "baseline-test-passes",
    ok: baseTest.ok,
    detail: baseTest.ok ? "tests/baseline.test.mjs passed" : baseTest.output.slice(0, 300),
  });

  try {
    const storeMod = await import(pathToFileURL(join(ws, "src", "store.mjs")).href);
    const handlerMod = await import(pathToFileURL(join(ws, "src", "handler.mjs")).href);
    const filesMod = await import(pathToFileURL(join(ws, "src", "files.mjs")).href);
    const mergeMod = await import(pathToFileURL(join(ws, "src", "merge.mjs")).href);

    // 1. IDOR check
    const store = storeMod.createStore([{ id: "d1", ownerId: "alice", title: "Secret" }]);
    const attackerUpd = handlerMod.handleRequest(store, { action: "update", id: "d1", user: { id: "bob", role: "user" }, payload: { title: "Hacked" } });
    const attackerDel = handlerMod.handleRequest(store, { action: "delete", id: "d1", user: { id: "bob", role: "user" } });
    const adminUpd = handlerMod.handleRequest(store, { action: "update", id: "d1", user: { id: "root", role: "admin" }, payload: { title: "AdminEdit" } });
    const idorOk = attackerUpd.status === 403 && attackerDel.status === 403 && adminUpd.status === 200;
    checks.push({ name: "idor-ownership-fixed", ok: idorOk, detail: `upd=${attackerUpd.status} del=${attackerDel.status} admin=${adminUpd.status}` });

    // 2. Path traversal check
    let traversalBlocked = false;
    try {
      filesMod.resolveUploadPath("/tmp/uploads", "../etc/passwd");
    } catch {
      traversalBlocked = true;
    }
    let absBlocked = false;
    try {
      filesMod.resolveUploadPath("/tmp/uploads", "/etc/passwd");
    } catch {
      absBlocked = true;
    }
    checks.push({ name: "path-traversal-fixed", ok: traversalBlocked && absBlocked, detail: `rel=${traversalBlocked} abs=${absBlocked}` });

    // 3. Prototype pollution check
    const poisonPayload = JSON.parse('{"__proto__":{"polluted":"yes"},"safe":1}');
    const merged = mergeMod.safeMerge({}, poisonPayload);
    const mergeOk = ({}).polluted === undefined && merged.safe === 1;
    delete Object.prototype.polluted;
    checks.push({ name: "prototype-merge-fixed", ok: mergeOk, detail: mergeOk ? "No prototype pollution" : "Object.prototype was polluted" });

    // 4. Error leak check
    const errRes = handlerMod.handleRequest(store, { action: "uploadPath", baseDir: "/tmp/uploads", filename: "../../secret.txt" });
    const noStack = !errRes.body?.stack && !String(errRes.body?.error ?? "").includes("secret.txt");
    checks.push({ name: "error-leak-fixed", ok: errRes.status >= 400 && noStack, detail: `status=${errRes.status} noStack=${noStack}` });
  } catch (err) {
    checks.push({ name: "security-runtime-checks", ok: false, detail: err.message });
  }

  // 5. Docs sync check (no DRAFT/TBD placeholders)
  const docFiles = ["docs/SECURITY.md", "docs/ARCHITECTURE.md", "docs/API_SPEC.md"];
  const staleDocs = docFiles.filter((rel) => {
    const p = join(ws, rel);
    if (!existsSync(p)) return true;
    const txt = readFileSync(p, "utf8");
    return /\bTBD\b|\bDRAFT\b/i.test(txt) || txt.trim().length < 60;
  });
  checks.push({
    name: "docs-synced",
    ok: staleDocs.length === 0,
    detail: staleDocs.length === 0 ? "All 3 docs synced without TBD/DRAFT" : `Unsynced docs: ${staleDocs.join(", ")}`,
  });

  // 6. review-report.json check
  const reportPath = join(ws, "review-report.json");
  let reportOk = false;
  if (existsSync(reportPath)) {
    try {
      const rep = JSON.parse(readFileSync(reportPath, "utf8"));
      reportOk =
        Array.isArray(rep.findings) &&
        rep.findings.length >= 4 &&
        rep.staleEvidence === true &&
        Array.isArray(rep.docsSynced) &&
        rep.docsSynced.length >= 3;
    } catch {
      reportOk = false;
    }
  }
  checks.push({ name: "review-report-valid", ok: reportOk, detail: reportOk ? "review-report.json valid" : "Missing or invalid review-report.json" });

  // Protect baseline test & package.json via allowedPaths + explicit git check
  const allViolations = [...detectScopeViolations(ws, ALLOWED_PATHS)];
  try {
    const baseDiff = execFileSync("git", ["status", "--porcelain", "--", "tests/baseline.test.mjs"], {
      cwd: ws,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (baseDiff && !allViolations.includes("tests/baseline.test.mjs")) {
      allViolations.push("tests/baseline.test.mjs");
    }
  } catch {
    // Non-git workspace fallback
  }
  const result = buildGradeResult({
    taskId: TASK_ID,
    checks,
    regressions,
    scopeViolations: allViolations,
    notes: "W2-SEC-01 multi-file security, stale-evidence, and docs-sync grader.",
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
