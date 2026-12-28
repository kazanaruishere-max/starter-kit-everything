// Non-destructive brownfield adoption audit (Node >=18, ESM, zero runtime dependencies).
// Read-only against production repo files; only writes local intelligence cache under .ske/.

import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { getRoboticsNativeTools, isRoboticsDomain, ROBOTICS_DOMAIN_PROFILE } from "./robotics.mjs";
import { readSnapshot, scanProject } from "./store.mjs";

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function detectCiWorkflows(root) {
  const wfDir = join(root, ".github", "workflows");
  if (!existsSync(wfDir)) return [];
  try {
    return readdirSync(wfDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(ya?ml)$/i.test(e.name))
      .map((e) => `.github/workflows/${e.name}`)
      .sort(compareStrings);
  } catch {
    return [];
  }
}

function buildRecommendations(checks, summary, robotics) {
  const recs = [];
  if (!checks.agentsMd) {
    recs.push("Add AGENTS.md with concise repo conventions, mandatory reading order, and verification rules.");
  }
  if (!checks.claudeMd) {
    recs.push("Add a thin CLAUDE.md adapter pointing to AGENTS.md for Claude Code compatibility.");
  }
  if (!checks.verifyMd) {
    recs.push("Add VERIFY.md listing exact build, lint, typecheck, and test commands.");
  }
  if (!checks.ciWorkflow) {
    recs.push("Add a CI workflow under .github/workflows/ to run verification commands on every PR.");
  }
  if (summary.testRunners.length === 0 && !robotics.active) {
    recs.push("No test runner detected from manifests; document or configure a deterministic test command.");
  }
  if (summary.manifests.length === 0 && !robotics.active) {
    recs.push("No supported manifest detected (package.json, pyproject.toml, Cargo.toml, go.mod); confirm repository root.");
  }
  if (robotics.active) {
    const hasPython = summary.stack.languages.some((l) => l.name === "python");
    const tools = getRoboticsNativeTools({ hasPython });
    recs.push(
      `Robotics/ROS 2 domain detected: verify with ${tools.map((t) => `\`${t.command}\``).join(", ")}.`,
    );
  }
  if (recs.length === 0) {
    recs.push("Baseline governance files and manifests are present. Run `node scripts/ske.mjs impact` before changes and use task packets with `ske guard`.");
  }
  return recs;
}

export function adoptProject(root, { domainProfile = null } = {}) {
  const absRoot = resolve(root);
  const scanResult = scanProject(absRoot);
  const snapshot = readSnapshot(absRoot);
  const facts = snapshot?.facts ?? [];
  const project = scanResult.project;
  const knownFiles = Object.keys(snapshot?.index?.files ?? {});
  const robotics = isRoboticsDomain(absRoot, { files: knownFiles, domainProfile });

  const languages = Object.entries(project.languages ?? {})
    .sort(([a], [b]) => compareStrings(a, b))
    .map(([name, fileCount]) => ({ name, fileCount }));

  const frameworks = [...new Set(
    facts
      .filter((f) => f.type === "framework" && typeof f.value?.name === "string")
      .map((f) => f.value.name),
  )].sort(compareStrings);

  const manifests = facts
    .filter((f) => f.type === "manifest")
    .map((f) => ({
      path: f.provenance?.filePath ?? f.id,
      ecosystem: f.value?.ecosystem ?? "unknown",
      name: f.value?.name ?? f.value?.module ?? null,
    }))
    .sort((a, b) => compareStrings(a.path, b.path));

  const testRunners = facts
    .filter((f) => f.type === "test_runner")
    .map((f) => ({
      command: f.value?.command ?? "",
      kind: f.value?.kind ?? "test",
      source: f.provenance?.filePath ?? f.id,
    }))
    .sort((a, b) => compareStrings(a.command, b.command));

  const entryPoints = [...new Set(
    facts
      .filter((f) => f.type === "entry_point")
      .map((f) => f.value?.path ?? f.provenance?.filePath ?? "")
      .filter(Boolean),
  )].sort(compareStrings);

  const testFileCount = facts.filter((f) => f.type === "test_file").length;

  const ciWorkflows = detectCiWorkflows(absRoot);
  const checks = {
    agentsMd: existsSync(join(absRoot, "AGENTS.md")),
    claudeMd: existsSync(join(absRoot, "CLAUDE.md")),
    verifyMd: existsSync(join(absRoot, "VERIFY.md")),
    ciWorkflow: ciWorkflows.length > 0,
    ciWorkflowFiles: ciWorkflows,
  };

  const checkItems = [checks.agentsMd, checks.claudeMd, checks.verifyMd, checks.ciWorkflow];
  const passedChecks = checkItems.filter(Boolean).length;
  const totalChecks = checkItems.length;
  const status = passedChecks === totalChecks
    ? "READY"
    : passedChecks >= 2
      ? "PARTIAL"
      : "NEEDS_SETUP";

  const summary = {
    fileCount: project.fileCount,
    factCount: project.factCount,
    testFileCount,
    stack: { languages, frameworks },
    manifests,
    testRunners,
    entryPoints,
  };

  const recommendations = buildRecommendations(checks, summary, robotics);

  const hasPython = languages.some((l) => l.name === "python");
  const roboticsMeta = robotics.active
    ? {
        domainProfile: ROBOTICS_DOMAIN_PROFILE,
        robotics: {
          active: true,
          reason: robotics.reason,
          indicators: robotics.indicators,
          recommendedTools: getRoboticsNativeTools({ hasPython }),
        },
      }
    : {};

  return {
    ok: true,
    root: absRoot,
    readOnly: true,
    cacheWritten: ".ske/",
    scanMode: scanResult.stats.mode,
    readiness: { status, passed: passedChecks, total: totalChecks },
    summary,
    checks,
    recommendations,
    ...roboticsMeta,
  };
}

export function formatAdoptReport(result) {
  const lines = [];
  lines.push(`adopt: readiness=${result.readiness.status} (${result.readiness.passed}/${result.readiness.total}) root=${result.root}`);
  lines.push(`adopt: mode=read-only (cache written: ${result.cacheWritten}, scan=${result.scanMode})`);
  lines.push(`adopt: files=${result.summary.fileCount} facts=${result.summary.factCount} testFiles=${result.summary.testFileCount}`);

  lines.push("");
  lines.push("Stack:");
  if (result.summary.stack.languages.length === 0) {
    lines.push("  - languages: (none detected)");
  } else {
    lines.push(`  - languages: ${result.summary.stack.languages.map((l) => `${l.name} (${l.fileCount})`).join(", ")}`);
  }
  lines.push(`  - frameworks: ${result.summary.stack.frameworks.length > 0 ? result.summary.stack.frameworks.join(", ") : "(none detected)"}`);

  lines.push("Manifests:");
  if (result.summary.manifests.length === 0) lines.push("  (none)");
  for (const m of result.summary.manifests) {
    lines.push(`  - ${m.path} (${m.ecosystem}${m.name ? `, ${m.name}` : ""})`);
  }

  lines.push("Test runners:");
  if (result.summary.testRunners.length === 0) lines.push("  (none)");
  for (const tr of result.summary.testRunners) {
    lines.push(`  - ${tr.command} [${tr.kind}] <- ${tr.source}`);
  }

  lines.push("Entry points:");
  if (result.summary.entryPoints.length === 0) lines.push("  (none)");
  for (const ep of result.summary.entryPoints) {
    lines.push(`  - ${ep}`);
  }

  lines.push("Governance checks:");
  lines.push(`  - AGENTS.md: ${result.checks.agentsMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - CLAUDE.md: ${result.checks.claudeMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - VERIFY.md: ${result.checks.verifyMd ? "PRESENT" : "MISSING"}`);
  lines.push(`  - CI workflow: ${result.checks.ciWorkflow ? `PRESENT (${result.checks.ciWorkflowFiles.join(", ")})` : "MISSING"}`);

  if (result.robotics?.active) {
    lines.push("Domain pack: robotics (ROS 2)");
    if (result.robotics.indicators.length > 0) {
      lines.push(`  - indicators: ${result.robotics.indicators.join(", ")}`);
    }
    lines.push("  - native tools:");
    for (const tool of result.robotics.recommendedTools) {
      lines.push(`    - ${tool.tool}: ${tool.command} — ${tool.reason}`);
    }
  }

  lines.push("Next steps:");
  result.recommendations.forEach((rec, i) => {
    lines.push(`  ${i + 1}. ${rec}`);
  });

  return lines.join("\n");
}
