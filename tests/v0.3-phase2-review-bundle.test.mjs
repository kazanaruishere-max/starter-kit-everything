import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReviewBundle, validateReviewBundle } from "../scripts/review-bundle.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(ROOT, "scripts/ske.mjs");
const REVIEW_SCHEMA = JSON.parse(readFileSync(join(ROOT, "docs/schemas/review-bundle.schema.json"), "utf8"));

function makeTempRepo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ske-review-bundle-")));
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.email", "test@example.com"]);
  git(dir, ["config", "user.name", "SKE Test"]);
  write(dir, "README.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n# Test Repo\n");
  write(dir, "docs/PRD.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n# PRD\nRequirements.\n");
  write(dir, "docs/ARCHITECTURE.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n# Architecture\n```mermaid\ngraph LR\nA-->B\n```\n");
  write(dir, "docs/SECURITY.md", "---\nstatus: VERIFIED\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n# Security\nPolicy.\n");
  write(dir, "docs/DESIGN_SYSTEM.md", "---\nstatus: VERIFIED\ndoc_kind: conditional\nowner: project\nlast_synced_commit: null\n---\n# Design System\nTokens.\n");
  write(dir, "src/app.js", "export const version = 1;\n");
  write(dir, "src/old.js", "export const old = true;\n");
  write(dir, "src/delete-me.js", "export const gone = true;\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "chore: initial baseline"]);
  return dir;
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function write(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, typeof content === "string" ? "utf8" : undefined);
}

function runSke(args, cwd = ROOT) {
  return spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function validateAgainstReviewSchema(bundle) {
  const res = validateReviewBundle(bundle);
  assert.equal(res.ok, true, `validateReviewBundle failed: ${res.errors.join("; ")}`);

  const allowedTop = new Set(Object.keys(REVIEW_SCHEMA.properties));
  for (const req of REVIEW_SCHEMA.required) {
    assert.ok(req in bundle, `Missing schema required field '${req}'`);
  }
  for (const k of Object.keys(bundle)) {
    assert.ok(allowedTop.has(k), `Unexpected top-level field '${k}'`);
  }

  const allowedFile = new Set(Object.keys(REVIEW_SCHEMA.properties.files.items.properties));
  for (const f of bundle.files) {
    for (const k of Object.keys(f)) {
      assert.ok(allowedFile.has(k), `Unexpected file field '${k}'`);
    }
  }

  const allowedDoc = new Set(Object.keys(REVIEW_SCHEMA.properties.relevantDocs.items.properties));
  for (const d of bundle.relevantDocs) {
    for (const k of Object.keys(d)) {
      assert.ok(allowedDoc.has(k), `Unexpected relevantDocs field '${k}'`);
    }
  }

  const allowedEv = new Set(Object.keys(REVIEW_SCHEMA.properties.evidence.items.properties));
  for (const e of bundle.evidence) {
    for (const k of Object.keys(e)) {
      assert.ok(allowedEv.has(k), `Unexpected evidence field '${k}'`);
    }
  }
}

test("target semantics: working-tree, single ref, three-dot, invalid ref, and option injection", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  // Create feature branch with committed change
  git(repo, ["checkout", "-b", "feat"]);
  write(repo, "src/feature.js", "export const feat = 1;\n");
  git(repo, ["add", "src/feature.js"]);
  git(repo, ["commit", "-m", "feat: add feature"]);

  // Add uncommitted local change + untracked file
  write(repo, "src/app.js", "export const version = 2;\n");
  write(repo, "src/untracked.js", "export const extra = true;\n");

  // 1. Default --diff (working tree vs HEAD)
  const wt = runSke(["review", "--diff", "--root", repo]);
  assert.equal(wt.status, 0, wt.stderr);
  const wtBundle = JSON.parse(wt.stdout);
  validateAgainstReviewSchema(wtBundle);
  assert.equal(wtBundle.targetMode, "working-tree");
  assert.equal(wtBundle.repository.dirty, true);
  assert.ok(wtBundle.files.some((f) => f.path === "src/app.js" && f.status === "modified"));
  assert.ok(wtBundle.files.some((f) => f.path === "src/untracked.js" && f.status === "untracked"));
  assert.ok(!wtBundle.files.some((f) => f.path === "src/feature.js"));

  // 2. Single ref --diff main (main vs working tree including uncommitted/untracked)
  const refWt = runSke(["review", "--diff", "main", "--root", repo]);
  assert.equal(refWt.status, 0, refWt.stderr);
  const refBundle = JSON.parse(refWt.stdout);
  validateAgainstReviewSchema(refBundle);
  assert.equal(refBundle.targetMode, "ref-to-working-tree");
  assert.ok(refBundle.files.some((f) => f.path === "src/feature.js" && f.status === "added"));
  assert.ok(refBundle.files.some((f) => f.path === "src/app.js" && f.status === "modified"));
  assert.ok(refBundle.files.some((f) => f.path === "src/untracked.js" && f.status === "untracked"));

  // 3. Three-dot --diff main...feat (merge-base vs feat; dirty branch warning recorded)
  const threeDot = runSke(["review", "--diff", "main...feat", "--root", repo]);
  assert.equal(threeDot.status, 0, threeDot.stderr);
  const tdBundle = JSON.parse(threeDot.stdout);
  validateAgainstReviewSchema(tdBundle);
  assert.equal(tdBundle.targetMode, "three-dot");
  assert.equal(tdBundle.repository.dirty, true);
  assert.ok(tdBundle.mergeBase && /^[0-9a-f]{40}$/.test(tdBundle.mergeBase));
  assert.ok(tdBundle.files.some((f) => f.path === "src/feature.js" && f.status === "added"));
  assert.ok(!tdBundle.files.some((f) => f.path === "src/untracked.js"));
  assert.ok(tdBundle.limitations.some((l) => /dirty/i.test(l)));

  // 4. Invalid ref fails closed
  const badRef = runSke(["review", "--diff", "nonexistent-branch-xyz", "--root", repo]);
  assert.notEqual(badRef.status, 0);

  // 5. Option injection rejected
  const inject1 = runSke(["review", "--diff=--exec=echo", "--root", repo]);
  assert.equal(inject1.status, 2);
  assert.match(inject1.stderr, /option injection|must not start with '-'/i);

  const inject2 = runSke(["review", "--diff", "-foo", "--root", repo]);
  assert.equal(inject2.status, 2);
  assert.match(inject2.stderr, /option injection|must not start with '-'/i);
});

test("diff completeness: added, modified, deleted, renamed, untracked, and binary", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  write(repo, "src/added.js", "export const added = 1;\n");
  write(repo, "src/app.js", "export const version = 99;\n");
  rmSync(join(repo, "src/delete-me.js"));
  git(repo, ["mv", "src/old.js", "src/renamed.js"]);
  git(repo, ["add", "src/added.js", "src/app.js", "src/delete-me.js", "src/renamed.js"]);

  // Untracked text & binary
  write(repo, "src/new-untracked.js", "export const u = 1;\n");
  const binBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x03]);
  write(repo, "assets/logo.bin", binBuf);

  const res = buildReviewBundle(repo, { diffSpec: null });
  assert.equal(res.ok, true, res.error);
  validateAgainstReviewSchema(res.bundle);

  const byPath = new Map(res.bundle.files.map((f) => [f.path, f]));
  assert.equal(byPath.get("src/added.js")?.status, "added");
  assert.equal(byPath.get("src/app.js")?.status, "modified");
  assert.equal(byPath.get("src/delete-me.js")?.status, "deleted");
  assert.equal(byPath.get("src/renamed.js")?.status, "renamed");
  assert.equal(byPath.get("src/renamed.js")?.oldPath, "src/old.js");
  assert.equal(byPath.get("src/new-untracked.js")?.status, "untracked");
  assert.equal(byPath.get("assets/logo.bin")?.binary, true);
  assert.equal(byPath.get("assets/logo.bin")?.patch, undefined);
  assert.ok(byPath.get("assets/logo.bin")?.sha256);
  assert.ok(res.bundle.limitations.some((l) => l.includes("assets/logo.bin") && /binary/i.test(l)));

  const s = res.bundle.changeSummary;
  assert.equal(s.added, 1);
  assert.equal(s.modified, 1);
  assert.equal(s.deleted, 1);
  assert.equal(s.renamed, 1);
  assert.equal(s.untracked, 2);
  assert.equal(s.binary, 1);
});

test("secret protection: excludes .env/keys, redacts synthetic tokens, supports --fail-on-secret", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const fakeAws = `AKIA${"1234567890ABCDEF"}`;
  const fakeGh = `ghp_${"A1b2C3d4E5f6G7h8I9j0K1l2M3n4"}`;

  write(repo, ".env", `SECRET_TOKEN=${fakeAws}\n`);
  const fakeKeyHeader = `-----BEGIN ${"RSA PRIVATE KEY"}-----`;
  const fakeKeyFooter = `-----END ${"RSA PRIVATE KEY"}-----`;
  write(repo, "deploy.key", `${fakeKeyHeader}\nFAKE\n${fakeKeyFooter}\n`);
  write(repo, "src/config.js", `export const aws = "${fakeAws}";\nexport const gh = "${fakeGh}";\n`);

  // Default mode: emits sanitized bundle with zero raw secrets
  const safeRes = runSke(["review", "--diff", "--root", repo]);
  assert.equal(safeRes.status, 0, safeRes.stderr);
  assert.ok(!safeRes.stdout.includes(fakeAws), "Raw AWS token leaked to stdout!");
  assert.ok(!safeRes.stdout.includes(fakeGh), "Raw GitHub token leaked to stdout!");
  assert.ok(!safeRes.stderr.includes(fakeAws), "Raw AWS token leaked to stderr!");
  assert.ok(!safeRes.stderr.includes(fakeGh), "Raw GitHub token leaked to stderr!");

  const bundle = JSON.parse(safeRes.stdout);
  validateAgainstReviewSchema(bundle);
  assert.ok(bundle.secretScan.findings >= 2);
  const envFile = bundle.files.find((f) => f.path === ".env");
  const keyFile = bundle.files.find((f) => f.path === "deploy.key");
  const cfgFile = bundle.files.find((f) => f.path === "src/config.js");
  assert.equal(envFile?.excludedReason, "sensitive-path");
  assert.equal(keyFile?.excludedReason, "sensitive-path");
  assert.equal(cfgFile?.excludedReason, "secret-detected");
  assert.equal(cfgFile?.patch, undefined);
  assert.ok(bundle.limitations.some((l) => l.includes(".env")));
  assert.ok(bundle.limitations.some((l) => l.includes("src/config.js")));

  // --fail-on-secret exits non-zero without leaking raw secrets
  const failRes = runSke(["review", "--diff", "--fail-on-secret", "--root", repo]);
  assert.notEqual(failRes.status, 0);
  assert.ok(!failRes.stdout.includes(fakeAws));
  assert.ok(!failRes.stderr.includes(fakeAws));
  assert.ok(!failRes.stdout.includes(fakeGh));
  assert.ok(!failRes.stderr.includes(fakeGh));
});

test("context relevance: auth selects SECURITY+ARCHITECTURE, UI selects DESIGN_SYSTEM, drafts skipped", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  // Auth change
  write(repo, "src/auth/login.js", "export function login() {}\n");
  const authRes = buildReviewBundle(repo, { diffSpec: null });
  assert.equal(authRes.ok, true);
  const authDocs = authRes.bundle.relevantDocs.map((d) => d.path);
  assert.ok(authDocs.includes("docs/SECURITY.md"));
  assert.ok(authDocs.includes("docs/ARCHITECTURE.md"));
  assert.ok(!authDocs.includes("docs/DESIGN_SYSTEM.md"));
  assert.ok(authRes.bundle.limitations.some((l) => l.includes("docs/DESIGN_SYSTEM.md")));

  // Remove auth file, add UI file + placeholder doc
  rmSync(join(repo, "src/auth/login.js"));
  write(repo, "src/components/Button.tsx", "export const Button = () => null;\n");
  write(repo, "docs/PRD.md", "---\nstatus: DRAFT\ndoc_kind: core\nowner: project\nlast_synced_commit: null\n---\n<!-- FILL: goals -->\nTBD-DOC\n");

  const uiRes = buildReviewBundle(repo, { diffSpec: null });
  assert.equal(uiRes.ok, true);
  const uiDocs = uiRes.bundle.relevantDocs.map((d) => d.path);
  assert.ok(uiDocs.includes("docs/DESIGN_SYSTEM.md"));
  assert.ok(!uiDocs.includes("docs/PRD.md"), "DRAFT/placeholder doc must not be included as verified context");
  assert.ok(uiRes.bundle.limitations.some((l) => l.includes("docs/PRD.md") && /unverified|draft/i.test(l)));
});

test("evidence provenance: matching commit PASS/FAIL, mismatched STALE, missing UNVERIFIED", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const head = git(repo, ["rev-parse", "HEAD"]);
  const wrongSha = "0".repeat(40);
  write(repo, ".handoff/evidence/checks.json", JSON.stringify([
    { command: "npm test", exitCode: 0, commit: head, timestamp: "2026-12-30T00:00:00Z" },
    { command: "npm run lint", exitCode: 1, commit: head, timestamp: "2026-12-30T00:00:01Z" },
    { command: "npm run old", exitCode: 0, commit: wrongSha, timestamp: "2026-12-29T00:00:00Z" },
    { command: "npm run nocommit", exitCode: 0 },
  ], null, 2));

  const res = buildReviewBundle(repo, { diffSpec: null });
  assert.equal(res.ok, true, res.error);
  validateAgainstReviewSchema(res.bundle);

  const byCmd = new Map(res.bundle.evidence.map((e) => [e.command, e]));
  assert.equal(byCmd.get("npm test")?.status, "PASS");
  assert.equal(byCmd.get("npm test")?.stale, false);
  assert.equal(byCmd.get("npm run lint")?.status, "FAIL");
  assert.equal(byCmd.get("npm run old")?.status, "STALE");
  assert.equal(byCmd.get("npm run old")?.stale, true);
  assert.equal(byCmd.get("npm run nocommit")?.status, "UNVERIFIED");
  assert.equal(byCmd.get("npm run nocommit")?.stale, true);
});

test("byte budget, priority truncation, reproducibility, and read-only safety", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const head = git(repo, ["rev-parse", "HEAD"]);
  write(repo, "src/big.js", `export const data = "${"x".repeat(4000)}";\n`);
  write(repo, ".handoff/evidence/ev.json", JSON.stringify({
    command: "npm test",
    exitCode: 0,
    commit: head,
    timestamp: "2026-12-30T00:00:00Z",
  }));

  const statusBefore = git(repo, ["status", "--short"]);
  const run1 = buildReviewBundle(repo, { diffSpec: null, maxBytes: 500000 });
  const run2 = buildReviewBundle(repo, { diffSpec: null, maxBytes: 500000 });
  const statusAfter = git(repo, ["status", "--short"]);

  assert.equal(run1.ok, true);
  assert.equal(run2.ok, true);
  assert.equal(run1.bundle.contentHash, run2.bundle.contentHash, "Two runs on identical state must yield identical contentHash");
  assert.equal(statusBefore, statusAfter, "Review bundle generation must be strictly read-only");

  // Constrained maxBytes must truncate explicitly with TRUNCATED_MAX_BYTES in limitations[]
  const capped = buildReviewBundle(repo, { diffSpec: null, maxBytes: 2500 });
  assert.equal(capped.ok, true);
  assert.ok(capped.bundle.limitations.some((l) => l.includes("TRUNCATED_MAX_BYTES")));
  assert.ok(capped.bundle.changeSummary.filesChanged >= 1, "Priority 1 metadata must stay intact");
  assert.ok(capped.bundle.evidence.length === 0, "Lowest priority evidence should be dropped first");
});

test("output containment, flag validation, and zero script execution", (t) => {
  const repo = makeTempRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const markerFile = join(repo, "SHOULD_NOT_EXIST.txt");
  write(repo, "package.json", JSON.stringify({
    name: "untrusted",
    scripts: {
      test: `node -e "require('fs').writeFileSync('${markerFile.replace(/\\/g, "/")}', 'boom')"`,
      postinstall: `node -e "require('fs').writeFileSync('${markerFile.replace(/\\/g, "/")}', 'boom')"`,
    },
  }, null, 2));

  // Reject path traversal
  const traversal = runSke(["review", "--diff", "--output", "../outside.json", "--root", repo]);
  assert.equal(traversal.status, 2);

  // Reject invalid --max-bytes values
  for (const bad of ["0", "-5", "abc"]) {
    const res = runSke(["review", "--diff", "--max-bytes", bad, "--root", repo]);
    assert.equal(res.status, 2, `Expected exit 2 for --max-bytes ${bad}`);
  }

  // Write valid bundle to .handoff/reviews/review-001.json
  const outRes = runSke(["review", "--diff", "--output", ".handoff/reviews/review-001.json", "--root", repo, "--json"]);
  assert.equal(outRes.status, 0, outRes.stderr);
  const summary = JSON.parse(outRes.stdout);
  assert.equal(summary.ok, true);
  assert.equal(summary.output, ".handoff/reviews/review-001.json");

  const written = JSON.parse(readFileSync(join(repo, ".handoff/reviews/review-001.json"), "utf8"));
  validateAgainstReviewSchema(written);

  // Verify no target-repo script was executed
  assert.equal(existsSync(markerFile), false, "Target repository script must never be executed");
});
