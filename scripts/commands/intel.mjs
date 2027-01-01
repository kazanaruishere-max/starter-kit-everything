// Core CLI command handlers for `ske detect`, `scan`, `context`, `impact`, and `adopt`.
// Node >=18, ESM, zero runtime dependencies.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { emitJsonError, emitJsonResult } from "../cli-output.mjs";
import { adoptProject, formatAdoptReport } from "../intel/adopt.mjs";
import { formatContextMarkdown, retrieveContext } from "../intel/context.mjs";
import { SKIP_DIRS as INTEL_SKIP_DIRS } from "../intel/files.mjs";
import { analyzeImpact, formatImpactReport } from "../intel/impact.mjs";
import { scanProject } from "../intel/store.mjs";
import { extractRootArg, readText, resolveOptionWithError } from "./cli-args.mjs";

const DETECT_SKIP_DIRS = new Set([
  ...INTEL_SKIP_DIRS,
  "venv",
  ".handoff",
  ".opencode",
]);

function detectPackageFrameworksAndCommands(pkg) {
  const frameworks = [];
  const commands = [];
  const allDeps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const scripts = pkg?.scripts ?? {};
  if ("next" in allDeps) frameworks.push("nextjs");
  if ("@nestjs/core" in allDeps) frameworks.push("nestjs");
  if ("jest" in allDeps || Object.values(scripts).some((s) => String(s).includes("jest"))) frameworks.push("jest");
  if ("vitest" in allDeps || Object.values(scripts).some((s) => String(s).includes("vitest"))) frameworks.push("vitest");
  for (const k of ["test", "lint", "typecheck", "build", "check"]) {
    if (scripts[k]) commands.push(`npm run ${k}`);
  }
  return { frameworks, commands };
}

function detectSubProjects(root, { maxDepth = 3 } = {}) {
  const subProjects = [];
  const stack = [{ dir: root, rel: "", depth: 0 }];
  while (stack.length > 0) {
    const { dir, rel, depth } = stack.pop();
    if (depth >= maxDepth) continue;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (!e.isDirectory() || DETECT_SKIP_DIRS.has(e.name)) continue;
      const subDir = join(dir, e.name);
      const subRel = rel ? `${rel}/${e.name}` : e.name;

      const pkgPath = join(subDir, "package.json");
      if (existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
          const { frameworks, commands } = detectPackageFrameworksAndCommands(pkg);
          subProjects.push({
            path: subRel,
            ecosystem: "node",
            manifest: `${subRel}/package.json`,
            frameworks,
            commands,
          });
        } catch {
          subProjects.push({
            path: subRel,
            ecosystem: "node",
            manifest: `${subRel}/package.json`,
            frameworks: [],
            commands: [],
          });
        }
      }

      const cargoPath = join(subDir, "Cargo.toml");
      if (existsSync(cargoPath)) {
        subProjects.push({
          path: subRel,
          ecosystem: "rust",
          manifest: `${subRel}/Cargo.toml`,
          frameworks: [],
          commands: ["cargo test", "cargo clippy -- -D warnings", "cargo fmt --check"],
        });
      }

      const pyprojectPath = join(subDir, "pyproject.toml");
      const reqPath = join(subDir, "requirements.txt");
      if (existsSync(pyprojectPath)) {
        const commands = [];
        let pyText = "";
        try { pyText = readFileSync(pyprojectPath, "utf8"); } catch { /* ignore */ }
        if (/\bpytest\b/.test(pyText)) commands.push("uv run pytest -q");
        if (/\bruff\b/.test(pyText)) commands.push("uv run ruff check .");
        if (/\bpyright\b/.test(pyText)) commands.push("uv run pyright");
        subProjects.push({
          path: subRel,
          ecosystem: "python",
          manifest: `${subRel}/pyproject.toml`,
          frameworks: [],
          commands,
        });
      } else if (existsSync(reqPath)) {
        const commands = [];
        let reqText = "";
        try { reqText = readFileSync(reqPath, "utf8"); } catch { /* ignore */ }
        if (/\bpytest\b/i.test(reqText)) commands.push("uv run pytest -q");
        subProjects.push({
          path: subRel,
          ecosystem: "python",
          manifest: `${subRel}/requirements.txt`,
          frameworks: [],
          commands,
        });
      }

      const goModPath = join(subDir, "go.mod");
      if (existsSync(goModPath)) {
        subProjects.push({
          path: subRel,
          ecosystem: "go",
          manifest: `${subRel}/go.mod`,
          frameworks: [],
          commands: ["go test ./...", "go vet ./..."],
        });
      }

      if (depth + 1 < maxDepth) {
        stack.push({ dir: subDir, rel: subRel, depth: depth + 1 });
      }
    }
  }
  return subProjects.sort((a, b) => (a.manifest < b.manifest ? -1 : a.manifest > b.manifest ? 1 : 0));
}

export function runDetect(root, { asJson = false } = {}) {
  const found = [];
  const add = (cmd, src) => { if (!found.some((f) => f.cmd === cmd)) found.push({ cmd, src }); };
  const pkg = readText(root, "package.json");
  if (pkg) {
    try {
      const scripts = JSON.parse(pkg).scripts ?? {};
      for (const k of ["test", "lint", "typecheck", "build", "check"]) if (scripts[k]) add(`npm run ${k}`, `package.json#scripts.${k}`);
    } catch { /* invalid JSON reported by check */ }
  }
  const py = readText(root, "pyproject.toml");
  if (py) {
    if (/\bpytest\b/.test(py)) add("uv run pytest -q", "pyproject.toml (pytest)");
    if (/\bruff\b/.test(py)) add("uv run ruff check .", "pyproject.toml (ruff)");
    if (/\bpyright\b/.test(py)) add("uv run pyright", "pyproject.toml (pyright)");
  }
  if (readText(root, "Cargo.toml")) {
    add("cargo test", "Cargo.toml"); add("cargo clippy -- -D warnings", "Cargo.toml"); add("cargo fmt --check", "Cargo.toml");
  }
  if (readText(root, "go.mod")) { add("go test ./...", "go.mod"); add("go vet ./...", "go.mod"); }
  const mk = readText(root, "Makefile");
  if (mk) {
    if (/^test:/m.test(mk)) add("make test", "Makefile#test");
    if (/^lint:/m.test(mk)) add("make lint", "Makefile#lint");
  }
  const subProjects = detectSubProjects(root, { maxDepth: 3 });
  const v = readText(root, "VERIFY.md");
  const tbdVerifyMarkers = v ? (v.match(/TBD-VERIFY/g) ?? []).length : null;

  if (asJson) {
    emitJsonResult({
      root: resolve(root),
      commands: found.map((f) => ({ command: f.cmd, source: f.src })),
      subProjects,
      tbdVerifyMarkers,
    });
    return 0;
  }

  for (const f of found) console.log(`DETECTED: ${f.cmd}  <- ${f.src}`);
  if (found.length === 0) console.log("DETECTED: none (no supported manifest commands found)");
  if (subProjects.length > 0) {
    console.log(`SUB-PROJECTS (${subProjects.length}):`);
    for (const sp of subProjects) {
      const fw = sp.frameworks.length > 0 ? ` [${sp.frameworks.join(", ")}]` : "";
      const cmds = sp.commands.length > 0 ? ` -> ${sp.commands.join(", ")}` : "";
      console.log(`  - ${sp.path} (${sp.ecosystem}${fw}) <- ${sp.manifest}${cmds}`);
    }
  }
  if (v) console.log(`TBD-VERIFY markers in VERIFY.md: ${tbdVerifyMarkers}`);
  return 0;
}

export function runScan(args, defaultRoot) {
  const full = args.includes("--full");
  const asJson = args.includes("--json");
  const result = scanProject(defaultRoot, { full });
  if (asJson) {
    emitJsonResult(result);
    return 0;
  }
  const { project, stats } = result;
  console.log(`scan: mode=${stats.mode} head=${project.headCommit ? project.headCommit.slice(0, 7) : "none"} branch=${project.branch ?? "none"}`);
  if (stats.fallbackReason) console.log(`scan: fallback to full (${stats.fallbackReason})`);
  console.log(`scan: files=${stats.totalFiles} rescanned=${stats.rescannedFiles} invalidated=${stats.invalidatedFiles}`);
  console.log(`scan: facts=${stats.totalFacts} (kept=${stats.keptFacts}, written=${stats.addedFacts})`);
  console.log("scan: wrote .ske/state/project.json, .ske/state/index.json, .ske/memory/project-facts.jsonl");
  return 0;
}

export function runContext(args, defaultRoot) {
  const asJson = args.includes("--json");
  const rootRes = extractRootArg(args, defaultRoot, ["--task", "--budget"]);
  if (!rootRes.ok) {
    if (asJson) emitJsonError("INVALID_ARGUMENT", rootRes.error);
    else console.error(`context ERROR: ${rootRes.error}`);
    return 2;
  }
  const taskOpt = resolveOptionWithError(args, "--task");
  if (!taskOpt.present || taskOpt.error) {
    const msg = taskOpt.error || 'missing required flag --task "<query>".';
    if (asJson) emitJsonError("MISSING_REQUIRED_FLAG", msg, { flag: "--task" });
    else {
      console.error(`context ERROR: ${msg}`);
      console.error('Usage: ske context --task "<query>" [root] [--root <dir>] [--budget <tokens>] [--json]');
    }
    return 2;
  }
  const budgetOpt = resolveOptionWithError(args, "--budget");
  if (budgetOpt.error) {
    const msg = `${budgetOpt.error} Example: --budget 1500`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--budget" });
    else console.error(`context ERROR: ${msg}`);
    return 2;
  }
  const budgetTokens = budgetOpt.present ? Number(budgetOpt.value) : 2000;
  if (!Number.isInteger(budgetTokens) || budgetTokens <= 0) {
    const msg = `Invalid --budget value '${budgetOpt.value}': must be a positive integer.`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--budget" });
    else console.error(msg);
    return 2;
  }
  const result = retrieveContext(rootRes.root, { task: taskOpt.value, budgetTokens });
  if (!result.ok) {
    if (asJson) emitJsonError("CONTEXT_ERROR", result.error);
    else console.error(`context: ${result.error}`);
    return 1;
  }
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatContextMarkdown(result));
  }
  return 0;
}

export function runImpact(args, defaultRoot) {
  const asJson = args.includes("--json");
  const filesOpt = resolveOptionWithError(args, "--files");
  if (filesOpt.error) {
    const msg = `${filesOpt.error} Example: --files scripts/ske.mjs`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--files" });
    else console.error(`impact ERROR: ${msg}`);
    return 2;
  }
  const baseOpt = resolveOptionWithError(args, "--base");
  if (baseOpt.error) {
    const msg = `${baseOpt.error} Example: --base HEAD~1`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--base" });
    else console.error(`impact ERROR: ${msg}`);
    return 2;
  }
  const files = filesOpt.present
    ? filesOpt.value.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined;
  const result = analyzeImpact(defaultRoot, { files, baseCommit: baseOpt.present ? baseOpt.value : null });
  if (!result.ok) {
    if (asJson) {
      emitJsonResult(result);
    } else {
      console.error(formatImpactReport(result));
    }
    return 1;
  }
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatImpactReport(result));
  }
  return 0;
}

export function runAdopt(args, defaultRoot) {
  const asJson = args.includes("--json");
  const domainOpt = resolveOptionWithError(args, "--domain");
  if (domainOpt.error) {
    const msg = `${domainOpt.error} Example: --domain robotics`;
    if (asJson) emitJsonError("INVALID_ARGUMENT", msg, { flag: "--domain" });
    else console.error(`adopt ERROR: ${msg}`);
    return 2;
  }
  const persist = args.includes("--persist");
  const result = adoptProject(defaultRoot, {
    domainProfile: domainOpt.present ? domainOpt.value : null,
    persist,
  });
  if (asJson) {
    emitJsonResult(result);
  } else {
    console.log(formatAdoptReport(result));
  }
  return 0;
}
