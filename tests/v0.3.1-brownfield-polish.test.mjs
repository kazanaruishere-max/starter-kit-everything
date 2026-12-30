import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

// Assemble synthetic values dynamically so gitleaks never flags this test file.
const SYNTH_BOT_KEY = ["BOT", "_TO", "KEN"].join("");
const SYNTH_SECRET_VAL = ["synth", "etic_val_", "987654", "3210_ab"].join("");
const SYNTH_LOCAL_VAL = ["local", "_dev_val_", "112233", "4455_cd"].join("");
const SYNTH_SQL_KEY = ["api", "_key"].join("");
const SYNTH_SQL_VAL = ["legacy", "_seed_val_", "000000", "1111_ef"].join("");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function runGit(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  return res;
}

function initGitRepo(root) {
  runGit(root, ["init"]);
  runGit(root, ["config", "user.email", "test@example.com"]);
  runGit(root, ["config", "user.name", "SKE Test"]);
}

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

test("Fix 1: secret-scan ignores build dirs, classifies gitStatus, reports engine, keeps real assignments, skips SQL DELETE WHERE", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-sec-"));
  try {
    initGitRepo(root);
    writeRel(root, ".gitignore", ".env.local\n");
    writeRel(root, "scripts/deploy.js", `const ${SYNTH_BOT_KEY} = "${SYNTH_SECRET_VAL}";\n`);
    writeRel(root, "scratch/probe.mjs", `const ${SYNTH_BOT_KEY} = "${SYNTH_SECRET_VAL}";\n`);
    writeRel(root, ".env.local", `${SYNTH_BOT_KEY}="${SYNTH_LOCAL_VAL}"\n`);
    writeRel(root, ".next/server/app.js", `const ${SYNTH_BOT_KEY} = "${SYNTH_SECRET_VAL}";\n`);
    writeRel(root, "target/debug/out.js", `const ${SYNTH_BOT_KEY} = "${SYNTH_SECRET_VAL}";\n`);
    writeRel(
      root,
      "supabase/migrations/015_cleanup.sql",
      `DELETE FROM api_keys WHERE ${SYNTH_SQL_KEY} = $1;\n`,
    );

    runGit(root, ["add", "scripts/deploy.js", ".gitignore", "supabase/migrations/015_cleanup.sql"]);
    runGit(root, ["commit", "-m", "chore: fixture"]);

    const res = runSke(["secret-scan", root, "--json"]);
    assert.equal(res.status, 1, "must fail-closed when real credentials exist");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.engine, "node-regex-fallback");
    assert.equal(parsed.ok, false);

    const byFile = new Map(parsed.findings.map((f) => [f.file, f]));
    assert.ok(byFile.has("scripts/deploy.js"), "must catch tracked literal assignment");
    assert.equal(byFile.get("scripts/deploy.js").gitStatus, "tracked");

    assert.ok(byFile.has("scratch/probe.mjs"), "must catch untracked scratch literal assignment");
    assert.equal(byFile.get("scratch/probe.mjs").gitStatus, "untracked");

    assert.ok(!byFile.has(".env.local"), "must skip gitignored local env by default");

    assert.ok(!byFile.has(".next/server/app.js"), "must skip .next build artifacts by default");
    assert.ok(!byFile.has("target/debug/out.js"), "must skip target build artifacts by default");
    assert.ok(!byFile.has("supabase/migrations/015_cleanup.sql"), "must not flag parameterized SQL DELETE WHERE predicate");

    // Opt-in --include-ignored scans gitignored local env files again and classifies gitStatus.
    const withIgnored = runSke(["secret-scan", root, "--include-ignored", "--json"]);
    assert.equal(withIgnored.status, 1);
    const withIgnoredParsed = JSON.parse(withIgnored.stdout);
    const envFinding = withIgnoredParsed.findings.find((f) => f.file === ".env.local");
    assert.ok(envFinding, "must flag gitignored local env when --include-ignored is passed");
    assert.equal(envFinding.gitStatus, "gitignored");

    // Opt-in --include-build scans build dirs again.
    const withBuild = runSke(["secret-scan", root, "--include-build", "--json"]);
    assert.equal(withBuild.status, 1);
    const withBuildParsed = JSON.parse(withBuild.stdout);
    assert.ok(withBuildParsed.findings.some((f) => f.file === ".next/server/app.js"));
    assert.ok(withBuildParsed.findings.some((f) => f.file === "target/debug/out.js"));

    // Verify raw synthetic values are never leaked.
    assert.ok(!res.stdout.includes(SYNTH_SECRET_VAL));
    assert.ok(!res.stdout.includes(SYNTH_LOCAL_VAL));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 2: audit recognizes framework entry points, defensive loopback guards, --summary, and --severity", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-audit-"));
  try {
    writeRel(root, "package.json", JSON.stringify({ name: "next-nest-fixture", version: "1.0.0" }, null, 2));
    writeRel(root, "src/app/dashboard/page.tsx", "export default function Page() { return null; }\n");
    writeRel(root, "src/app/layout.tsx", "export default function Layout({ children }) { return children; }\n");
    writeRel(root, "src/app/api/health/route.ts", "export function GET() { return new Response('ok'); }\n");
    writeRel(root, "middleware.ts", "export function middleware() {}\n");
    writeRel(root, "v3/gateway-nest/src/auth.controller.ts", "export class AuthController {}\n");
    writeRel(root, "src/lib/real-orphan.ts", "export function unused() { return 1; }\n");

    for (let i = 0; i < 15; i++) {
      writeRel(root, `src/lib/orphan-${i}.ts`, `export const v${i} = ${i};\n`);
    }

    const localHost = ["local", "host"].join("");
    const loopbackIp = ["127.0", ".0.1"].join("");
    writeRel(
      root,
      "src/lib/host-guard.ts",
      [
        `export function isInternalHost(host: string) { return host === "${localHost}" || host === "${loopbackIp}"; }`,
        `export function check(host: string) { if (!host.includes("${loopbackIp}")) return false; return true; }`,
        `export const activeUrl = "http://${localHost}:3000/api";`,
        "// TODO-NOTE: helper",
      ].join("\n"),
    );

    const fullRes = runSke(["audit", root, "--json"]);
    assert.equal(fullRes.status, 0, fullRes.stderr);
    const full = JSON.parse(fullRes.stdout);

    const orphans = full.orphanCandidates.map((c) => c.file);
    assert.ok(!orphans.includes("src/app/dashboard/page.tsx"));
    assert.ok(!orphans.includes("src/app/layout.tsx"));
    assert.ok(!orphans.includes("src/app/api/health/route.ts"));
    assert.ok(!orphans.includes("middleware.ts"));
    assert.ok(!orphans.includes("v3/gateway-nest/src/auth.controller.ts"));
    assert.ok(orphans.includes("src/lib/real-orphan.ts"));

    const loopbacks = full.findings.filter((f) => f.kind === "hardcoded_loopback");
    assert.equal(loopbacks.length, 1, `expected only active hardcoded URL, got ${JSON.stringify(loopbacks)}`);
    assert.equal(loopbacks[0].line, 3);

    // --summary compacts JSON output significantly and caps samples at 10.
    const summaryRes = runSke(["audit", root, "--summary", "--json"]);
    assert.equal(summaryRes.status, 0, summaryRes.stderr);
    const summary = JSON.parse(summaryRes.stdout);
    assert.equal(summary.mode, "summary");
    assert.ok(summary.sampleFindings.length + summary.sampleOrphans.length <= 10);
    assert.ok(summaryRes.stdout.length < fullRes.stdout.length, "summary output must be smaller than full output");

    // --severity medium excludes info items (orphanCandidates and todo markers).
    const medRes = runSke(["audit", root, "--severity", "medium", "--json"]);
    assert.equal(medRes.status, 0, medRes.stderr);
    const med = JSON.parse(medRes.stdout);
    assert.equal(med.orphanCandidates.length, 0);
    assert.equal(med.summary.info, 0);
    assert.equal(med.summary.medium, 1);

    // Invalid --severity fails with exit 2.
    const badSev = runSke(["audit", root, "--severity", "critical"]);
    assert.equal(badSev.status, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 3: detect discovers polyglot subProjects and skips build/vendor dirs", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-detect-"));
  try {
    writeRel(root, "package.json", JSON.stringify({ name: "polyglot-root", scripts: { test: "node --test" } }, null, 2));
    writeRel(
      root,
      "v3/gateway-nest/package.json",
      JSON.stringify({
        name: "gateway-nest",
        dependencies: { "@nestjs/core": "^10.0.0" },
        devDependencies: { jest: "^29.0.0" },
        scripts: { test: "jest", build: "nest build" },
      }, null, 2),
    );
    writeRel(root, "v3/security-rust/Cargo.toml", '[package]\nname = "sec"\nversion = "0.1.0"\n');
    writeRel(root, "v3/worker-python/requirements.txt", "pytest>=8.0\nfastapi>=0.110\n");
    writeRel(root, "services/billing-go/go.mod", "module example.com/billing\n\ngo 1.22\n");
    writeRel(root, "node_modules/ignored-pkg/package.json", JSON.stringify({ name: "ignored" }));
    writeRel(root, "target/ignored-rust/Cargo.toml", '[package]\nname = "ignored"\n');

    const res = runSke(["detect", root, "--json"]);
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);

    assert.ok(parsed.commands.some((c) => c.command === "npm run test"));
    const byPath = new Map(parsed.subProjects.map((sp) => [sp.path, sp]));

    assert.equal(byPath.get("v3/gateway-nest")?.ecosystem, "node");
    assert.ok(byPath.get("v3/gateway-nest")?.frameworks.includes("nestjs"));
    assert.ok(byPath.get("v3/gateway-nest")?.frameworks.includes("jest"));
    assert.equal(byPath.get("v3/security-rust")?.ecosystem, "rust");
    assert.equal(byPath.get("v3/worker-python")?.ecosystem, "python");
    assert.equal(byPath.get("services/billing-go")?.ecosystem, "go");
    assert.ok(!byPath.has("node_modules/ignored-pkg"));
    assert.ok(!byPath.has("target/ignored-rust"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 4: init --mode local does not exclude already git-tracked files", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-init-local-"));
  try {
    initGitRepo(root);
    writeRel(root, "AGENTS.md", "# Existing team agents guide\n");
    writeRel(root, "GEMINI.md", "# Existing team gemini guide\n");
    writeRel(root, "CLAUDE.md", "# Existing team claude guide\n");
    runGit(root, ["add", "AGENTS.md", "GEMINI.md", "CLAUDE.md"]);
    runGit(root, ["commit", "-m", "docs: add existing agent instructions"]);

    const res = runSke(["init", root, "--mode", "local", "--profile", "hackathon", "--json"]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);

    assert.ok(parsed.exclude.skippedTracked.includes("AGENTS.md"));
    assert.ok(parsed.exclude.skippedTracked.includes("GEMINI.md"));
    assert.ok(parsed.exclude.skippedTracked.includes("CLAUDE.md"));

    const excludeContent = readFileSync(join(root, ".git/info/exclude"), "utf8");
    const lines = excludeContent.split(/\r?\n/).map((l) => l.trim());
    assert.ok(!lines.includes("AGENTS.md"), "tracked AGENTS.md must not be excluded");
    assert.ok(!lines.includes("GEMINI.md"), "tracked GEMINI.md must not be excluded");
    assert.ok(!lines.includes("CLAUDE.md"), "tracked CLAUDE.md must not be excluded");
    assert.ok(lines.includes(".handoff/"), "new SKE artifact .handoff/ must still be excluded");
    assert.ok(lines.includes(".ske/"), "new SKE artifact .ske/ must still be excluded");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 5: capabilities exits 0 gracefully when manifest missing, 1 with --strict or invalid JSON", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-cap-"));
  try {
    const soft = runSke(["capabilities", root]);
    assert.equal(soft.status, 0, soft.stderr);
    assert.match(soft.stdout, /N\/A/);

    const softJson = runSke(["capabilities", root, "--json"]);
    assert.equal(softJson.status, 0, softJson.stderr);
    const parsed = JSON.parse(softJson.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.status, "not_configured");
    assert.equal(parsed.manifestPresent, false);

    const strictMissing = runSke(["capabilities", root, "--strict"]);
    assert.equal(strictMissing.status, 1, "--strict must fail when manifest is missing");

    writeRel(root, "docs/registry/capabilities.json", "{ broken json");
    const corrupt = runSke(["capabilities", root]);
    assert.equal(corrupt.status, 1, "corrupt manifest must fail closed even without --strict");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Fix 6: check in project mode reports always-loaded token budget and warns when over 2000 tokens", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-v031-check-budget-"));
  try {
    initGitRepo(root);
    const initRes = runSke(["init", root, "--mode", "local", "--profile", "hackathon"]);
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    // Grow existing AGENTS.md past 2000 est. tokens (~8400 chars).
    writeRel(root, "AGENTS.md", `${"# Large existing AGENTS.md\n"}${"rule line for brownfield repo.\n".repeat(290)}`);

    const checkText = runSke(["check", root]);
    assert.equal(checkText.status, 0, `project mode warning must be non-fatal: ${checkText.stdout}\n${checkText.stderr}`);
    assert.match(checkText.stdout, /budget: always-loaded total ~/);
    assert.match(checkText.stdout, /WARNING:.*exceed ~2000 est\. tokens/);

    const checkJson = runSke(["check", root, "--json"]);
    assert.equal(checkJson.status, 0, checkJson.stderr || checkJson.stdout);
    const parsed = JSON.parse(checkJson.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.mode, "project");
    assert.ok(parsed.budget.totalTokens > 2000);
    assert.equal(parsed.budget.overBudget, true);
    assert.ok(parsed.warnings.some((w) => w.includes("2000")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
