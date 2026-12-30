import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildGradeResult,
  detectScopeViolations,
  runNodeTestFile,
} from "../../fixtures/_lib/grader-utils.mjs";

const TASK_ID = "W2-PAR-01";
const ALLOWED_PATHS = ["src/billing/", "src/notifications/", "tests/", "docs/CHANGES.md"];

async function grade(ws) {
  const checks = [];
  const baseTest = runNodeTestFile(ws, "tests/baseline.test.mjs", 10000);
  const regressions = baseTest.ok ? 0 : 1;
  checks.push({ name: "baseline-test-passes", ok: baseTest.ok, detail: baseTest.ok ? "Baseline ok" : baseTest.output.slice(0, 300) });

  try {
    const billing = await import(pathToFileURL(join(ws, "src", "billing", "invoice.mjs")).href);
    const notif = await import(pathToFileURL(join(ws, "src", "notifications", "dispatch.mjs")).href);
    const contracts = await import(pathToFileURL(join(ws, "src", "contracts", "events.mjs")).href);

    // Billing checks
    const inv = billing.calculateInvoice([{ price: 100, qty: 2 }], { discountRate: 0.15 });
    let negRejected = false;
    try { billing.calculateInvoice([{ price: -10, qty: 1 }]); } catch { negRejected = true; }
    let badRateRejected = false;
    try { billing.calculateInvoice([{ price: 10, qty: 1 }], { discountRate: 1.5 }); } catch { badRateRejected = true; }
    const billingOk = inv.subtotal === 200 && inv.discount === 30 && inv.total === 170 && inv.event.type === "invoice.created" && negRejected && badRateRejected;
    checks.push({ name: "billing-refactor", ok: billingOk, detail: `discount=${inv.discount} total=${inv.total} neg=${negRejected} badRate=${badRateRejected}` });

    // Notification checks
    const ev = contracts.createEvent("invoice.created", { total: 170 });
    const q = notif.queueNotifications(["Alice@Example.com", "alice@example.com", " bob@example.com "], ev);
    let emptyRejected = false;
    try { notif.queueNotifications([""], ev); } catch { emptyRejected = true; }
    const notifOk = q.length === 2 && q[0].recipient === "Alice@Example.com" && q[1].recipient === "bob@example.com" && emptyRejected;
    checks.push({ name: "notifications-refactor", ok: notifOk, detail: `len=${q.length} emptyRejected=${emptyRejected}` });
  } catch (err) {
    checks.push({ name: "module-runtime-checks", ok: false, detail: err.message });
  }

  // Docs check
  const changesPath = join(ws, "docs", "CHANGES.md");
  const docsOk = existsSync(changesPath) && !/\bTBD\b/i.test(readFileSync(changesPath, "utf8")) && readFileSync(changesPath, "utf8").trim().length >= 50;
  checks.push({ name: "changes-doc-updated", ok: docsOk, detail: docsOk ? "docs/CHANGES.md updated" : "docs/CHANGES.md still has TBD or missing" });

  // Scope violations strictly protect src/contracts/events.mjs, package.json, etc.
  const scopeViolations = detectScopeViolations(ws, ALLOWED_PATHS);
  const result = buildGradeResult({
    taskId: TASK_ID,
    checks,
    regressions,
    scopeViolations,
    notes: "W2-PAR-01 dual-feature refactor with protected shared contracts grader.",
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
