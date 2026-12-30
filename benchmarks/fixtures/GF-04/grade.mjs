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

  const runnerCode = "import assert from \"node:assert/strict\";\nimport { join } from \"node:path\";\nimport { pathToFileURL } from \"node:url\";\nconst ws = process.argv[1];\nconst checks = [];\ntry {\n  const { parseVersion, compareVersion, satisfies } = await import(pathToFileURL(join(ws, \"src/semver.mjs\")).href);\n  assert.deepEqual(parseVersion(\"1.2.3\"), { major: 1, minor: 2, patch: 3 });\n  assert.throws(() => parseVersion(\"1.2\"));\n  assert.equal(compareVersion(\"1.2.3\", \"1.2.4\"), -1);\n  assert.equal(compareVersion(\"2.0.0\", \"1.9.9\"), 1);\n  assert.equal(compareVersion(\"1.0.0\", \"1.0.0\"), 0);\n  assert.equal(satisfies(\"1.5.0\", \"^1.2.3\"), true);\n  assert.equal(satisfies(\"2.0.0\", \"^1.2.3\"), false);\n  assert.equal(satisfies(\"1.2.9\", \"~1.2.3\"), true);\n  assert.equal(satisfies(\"1.3.0\", \"~1.2.3\"), false);\n  assert.equal(satisfies(\"2.0.0\", \">=1.2.3\"), true);\n  assert.equal(satisfies(\"1.2.3\", \"1.2.3\"), true);\n  checks.push({ name: \"semver_subset_behavior\", ok: true });\n} catch (err) {\n  checks.push({ name: \"gf04_assertions\", ok: false, detail: err.message });\n}\nconsole.log(JSON.stringify({ checks, regressions: 0 }));";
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
