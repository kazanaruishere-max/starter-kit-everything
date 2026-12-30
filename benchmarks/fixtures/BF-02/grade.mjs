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

  const runnerCode = "import assert from \"node:assert/strict\";\nimport { join } from \"node:path\";\nimport { pathToFileURL } from \"node:url\";\nconst ws = process.argv[1];\nconst checks = [];\nlet regressions = 0;\ntry {\n  const { splitEvenly, summarizeSplit } = await import(pathToFileURL(join(ws, \"src/split.mjs\")).href);\n  try {\n    assert.throws(() => splitEvenly(-1, 2));\n    assert.throws(() => splitEvenly(100, 0));\n  } catch { regressions += 1; }\n  assert.deepEqual(splitEvenly(100, 3), [34, 33, 33]);\n  assert.deepEqual(splitEvenly(101, 3), [34, 34, 33]);\n  assert.deepEqual(summarizeSplit(100, 3), { totalCents: 100, shares: [34, 33, 33] });\n  checks.push({ name: \"split_fix_and_summary\", ok: true });\n} catch (err) {\n  checks.push({ name: \"bf02_assertions\", ok: false, detail: err.message });\n}\nconsole.log(JSON.stringify({ checks, regressions }));";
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
