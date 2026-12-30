import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildGradeResult, detectScopeViolations } from "../_lib/grader-utils.mjs";
import { readFileSync } from "node:fs";

const task = JSON.parse(readFileSync(new URL("./task.json", import.meta.url), "utf8"));

export function grade(workspaceDir) {
  const ws = resolve(workspaceDir);
  const scopeViolations = detectScopeViolations(ws, task.allowedPaths);
  const checks = [];
  let regressions = 0;

  const runnerCode = "import assert from \"node:assert/strict\";\nimport { join } from \"node:path\";\nimport { pathToFileURL } from \"node:url\";\nconst ws = process.argv[1];\nconst checks = [];\ntry {\n  const { createPriorityQueue } = await import(pathToFileURL(join(ws, \"src/queue.mjs\")).href);\n  const q = createPriorityQueue();\n  assert.equal(q.dequeue(), undefined);\n  q.enqueue(\"low\", 1);\n  q.enqueue(\"high-1\", 10);\n  q.enqueue(\"mid\", 5);\n  q.enqueue(\"high-2\", 10);\n  assert.equal(q.peek(), \"high-1\");\n  assert.equal(q.size(), 4);\n  assert.equal(q.dequeue(), \"high-1\");\n  assert.equal(q.dequeue(), \"high-2\");\n  assert.equal(q.dequeue(), \"mid\");\n  assert.equal(q.dequeue(), \"low\");\n  assert.equal(q.size(), 0);\n  checks.push({ name: \"priority_queue_behavior\", ok: true });\n} catch (err) {\n  checks.push({ name: \"gf05_assertions\", ok: false, detail: err.message });\n}\nconsole.log(JSON.stringify({ checks, regressions: 0 }));";
  try {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", runnerCode, ws], {
      cwd: ws,
      encoding: "utf8",
      timeout: task.timeoutMs ?? 15000,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const parsed = JSON.parse(out.trim().split(/\r?\n/).pop());
    for (const c of parsed.checks) checks.push(c);
    regressions = parsed.regressions ?? 0;
  } catch (err) {
    const detail = (err.stdout ?? "") + (err.stderr ?? "") || err.message;
    checks.push({ name: "objective_assertions", ok: false, detail: detail.slice(0, 600) });
  }

  return buildGradeResult({
    taskId: task.taskId,
    checks,
    regressions,
    scopeViolations,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const ws = process.argv[2];
  if (!ws) {
    console.error("Usage: node grade.mjs <workspace-dir>");
    process.exit(2);
  }
  const result = grade(ws);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.verified_task_success ? 0 : 1);
}
