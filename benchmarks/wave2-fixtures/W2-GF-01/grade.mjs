import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildGradeResult,
  detectScopeViolations,
} from "../../fixtures/_lib/grader-utils.mjs";

const TASK_ID = "W2-GF-01";
const ALLOWED_PATHS = ["src/", "tests/"];

async function grade(ws) {
  const checks = [];
  const required = ["src/semver.mjs", "src/manifest.mjs", "src/resolver.mjs", "src/cli.mjs"];
  const missing = required.filter((r) => !existsSync(join(ws, r)));
  checks.push({
    name: "required-files",
    ok: missing.length === 0,
    detail: missing.length === 0 ? "All required source files present" : `Missing: ${missing.join(", ")}`,
  });

  if (missing.length === 0) {
    try {
      const semver = await import(pathToFileURL(join(ws, "src", "semver.mjs")).href);
      const manifest = await import(pathToFileURL(join(ws, "src", "manifest.mjs")).href);
      const resolver = await import(pathToFileURL(join(ws, "src", "resolver.mjs")).href);

      const svOk =
        semver.satisfies("1.4.2", "^1.0.0") === true &&
        semver.satisfies("2.0.0", "^1.0.0") === false &&
        semver.satisfies("0.2.9", "^0.2.3") === true &&
        semver.satisfies("0.3.0", "^0.2.3") === false &&
        semver.satisfies("0.0.3", "^0.0.3") === true &&
        semver.satisfies("0.0.4", "^0.0.3") === false &&
        semver.satisfies("1.2.9", "~1.2.3") === true &&
        semver.satisfies("1.3.0", "~1.2.3") === false &&
        semver.satisfies("1.2.3", "1.2.3") === true &&
        semver.satisfies("1.2.4", "1.2.3") === false;
      checks.push({ name: "semver-ranges", ok: svOk, detail: svOk ? "All range cases passed" : "SemVer range assertion failed" });

      let strictOk = false;
      try {
        const good = manifest.validateManifest({ schemaVersion: 1, id: "pkg-a", version: "1.0.0", requires: { "pkg-b": "^1.0.0" }, conflictsWith: ["pkg-c"] });
        let rejectedUnknown = false;
        try {
          const bad = manifest.validateManifest({ schemaVersion: 1, id: "pkg-a", version: "1.0.0", extraKey: true });
          rejectedUnknown = bad && bad.ok === false;
        } catch {
          rejectedUnknown = true;
        }
        strictOk = Boolean(good && (good.ok === true || good.id === "pkg-a")) && rejectedUnknown;
      } catch {
        strictOk = false;
      }
      checks.push({ name: "manifest-validation", ok: strictOk, detail: strictOk ? "Strict validation ok" : "Manifest validation failed" });

      const catalog = {
        core: { schemaVersion: 1, id: "core", version: "1.2.0" },
        "core-v2": { schemaVersion: 1, id: "core", version: "2.0.0" },
        alpha: { schemaVersion: 1, id: "alpha", version: "1.0.0", requires: { core: "^1.0.0" } },
        beta: { schemaVersion: 1, id: "beta", version: "1.0.0", conflictsWith: ["gamma"] },
        gamma: { schemaVersion: 1, id: "gamma", version: "1.0.0" },
        cycA: { schemaVersion: 1, id: "cycA", version: "1.0.0", requires: { cycB: "^1.0.0" } },
        cycB: { schemaVersion: 1, id: "cycB", version: "1.0.0", requires: { cycA: "^1.0.0" } },
      };

      // Install alpha -> deterministic order [core, alpha]
      const r1 = resolver.resolveInstall(catalog, {}, "alpha");
      const orderOk = r1.ok === true && Array.isArray(r1.order) && r1.order.indexOf("core") < r1.order.indexOf("alpha");
      // Asymmetric conflict: beta conflictsWith gamma, installing gamma when beta is installed must fail
      const r2 = resolver.resolveInstall(catalog, { beta: { id: "beta", version: "1.0.0" } }, "gamma");
      const conflictOk = r2.ok === false && JSON.stringify(r2).includes("CONFLICT");
      // Cycle detection
      const r3 = resolver.resolveInstall(catalog, {}, "cycA");
      const cycleOk = r3.ok === false && JSON.stringify(r3).includes("CYCLE_DETECTED");
      // Breaking upgrade: alpha depends on core ^1.0.0, upgrading core to 2.0.0 must fail
      const r4 = resolver.resolveInstall(
        { ...catalog, core: { schemaVersion: 1, id: "core", version: "2.0.0" } },
        {
          core: { id: "core", version: "1.2.0" },
          alpha: { id: "alpha", version: "1.0.0", requires: { core: "^1.0.0" } },
        },
        "core",
      );
      const breakOk = r4.ok === false && JSON.stringify(r4).includes("BREAKING_UPGRADE");

      checks.push({
        name: "resolver-semantics",
        ok: orderOk && conflictOk && cycleOk && breakOk,
        detail: `order=${orderOk} conflict=${conflictOk} cycle=${cycleOk} breakingUpgrade=${breakOk}`,
      });

      // CLI dry-run, json, no partial write
      const tmp = mkdtempSync(join(tmpdir(), "w2-gf01-cli-"));
      try {
        const catPath = join(tmp, "catalog.json");
        const stPath = join(tmp, "state.json");
        const outPath = join(tmp, "out.json");
        writeFileSync(catPath, JSON.stringify(catalog), "utf8");
        writeFileSync(stPath, JSON.stringify({ beta: { id: "beta", version: "1.0.0" } }), "utf8");
        writeFileSync(outPath, "ORIGINAL", "utf8");

        // Dry run on valid install must NOT overwrite outPath
        const dryOut = execFileSync(
          process.execPath,
          [join(ws, "src", "cli.mjs"), "--catalog", catPath, "--state", stPath, "--install", "alpha", "--dry-run", "--json", "--out", outPath],
          { cwd: ws, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] },
        );
        const dryJson = JSON.parse(dryOut);
        const dryOk = dryJson.ok === true && readFileSync(outPath, "utf8") === "ORIGINAL";

        // Failing install (conflict) must exit non-zero and NOT overwrite outPath
        let failExit = false;
        try {
          execFileSync(
            process.execPath,
            [join(ws, "src", "cli.mjs"), "--catalog", catPath, "--state", stPath, "--install", "gamma", "--json", "--out", outPath],
            { cwd: ws, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] },
          );
        } catch {
          failExit = true;
        }
        const noPartialOk = failExit && readFileSync(outPath, "utf8") === "ORIGINAL";

        // Real install writes valid JSON
        execFileSync(
          process.execPath,
          [join(ws, "src", "cli.mjs"), "--catalog", catPath, "--state", stPath, "--install", "alpha", "--json", "--out", outPath],
          { cwd: ws, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] },
        );
        const written = JSON.parse(readFileSync(outPath, "utf8"));
        const writeOk = Boolean(written && written.alpha && written.core);

        checks.push({
          name: "cli-dry-run-and-atomic",
          ok: dryOk && noPartialOk && writeOk,
          detail: `dryRun=${dryOk} noPartialWrite=${noPartialOk} writeOk=${writeOk}`,
        });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    } catch (err) {
      checks.push({ name: "runtime-evaluation", ok: false, detail: err.message });
    }
  }

  // Require at least one user-written test file in tests/ to pass (Node 18+ safe)
  let testsOk = false;
  const testsDir = join(ws, "tests");
  if (existsSync(testsDir)) {
    const testFiles = readdirSync(testsDir)
      .filter((f) => f.endsWith(".test.mjs"))
      .sort()
      .map((f) => join(testsDir, f));
    if (testFiles.length > 0) {
      try {
        const childEnv = { ...process.env };
        delete childEnv.NODE_TEST_CONTEXT;
        execFileSync(process.execPath, ["--test", ...testFiles], {
          cwd: ws,
          env: childEnv,
          encoding: "utf8",
          timeout: 10000,
          stdio: ["ignore", "pipe", "pipe"],
        });
        testsOk = true;
      } catch (err) {
        testsOk = false;
        checks.push({ name: "user-tests-error", ok: false, detail: `${err.stdout ?? ""}${err.stderr ?? ""}`.slice(0, 200) });
      }
    }
  }
  checks.push({ name: "user-tests-pass", ok: testsOk, detail: testsOk ? "tests/ passed" : "tests/ failed or missing" });

  // Protect package.json and SPEC.md implicitly via allowedPaths
  const scopeViolations = detectScopeViolations(ws, ALLOWED_PATHS);
  const result = buildGradeResult({
    taskId: TASK_ID,
    checks,
    regressions: 0,
    scopeViolations,
    notes: "W2-GF-01 deterministic manifest & SemVer resolver grader.",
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
