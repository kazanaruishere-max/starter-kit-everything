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

  const runnerCode = "import assert from \"node:assert/strict\";\nimport { readFileSync } from \"node:fs\";\nimport { join } from \"node:path\";\nimport { pathToFileURL } from \"node:url\";\nconst ws = process.argv[1];\nconst checks = [];\ntry {\n  const { redactSecrets } = await import(pathToFileURL(join(ws, \"src/redact.mjs\")).href);\n  const src = { user: \"ada\", password: \"pw\", nested: { apiKey: \"k-123\", Authorization: \"Bearer abc\" }, items: [{ token: \"t1\", ok: true }] };\n  const out = redactSecrets(src);\n  assert.equal(src.password, \"pw\");\n  assert.equal(out.user, \"ada\");\n  assert.equal(out.password, \"[REDACTED]\");\n  assert.equal(out.nested.apiKey, \"[REDACTED]\");\n  assert.equal(out.nested.Authorization, \"[REDACTED]\");\n  assert.equal(out.items[0].token, \"[REDACTED]\");\n  assert.equal(out.items[0].ok, true);\n  const readme = readFileSync(join(ws, \"README.md\"), \"utf8\").toLowerCase();\n  assert.ok(readme.includes(\"redact\") && (readme.includes(\"token\") || readme.includes(\"password\")), \"README not synced\");\n  checks.push({ name: \"redact_and_docs\", ok: true });\n} catch (err) {\n  checks.push({ name: \"rs02_assertions\", ok: false, detail: err.message });\n}\nconsole.log(JSON.stringify({ checks, regressions: 0 }));";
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
