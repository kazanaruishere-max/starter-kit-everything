import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const SKE_BIN = resolve("scripts/ske.mjs");

function runGit(cwd, args) {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  return res.stdout;
}

function runSke(cwd, args) {
  const res = spawnSync(process.execPath, [SKE_BIN, ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return res;
}

function initTempGitRepo(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  runGit(dir, ["init"]);
  runGit(dir, ["config", "user.email", "test@example.com"]);
  runGit(dir, ["config", "user.name", "SKE Test"]);
  return dir;
}

test("v0.5.2 fix 1: guard handles large ignored directories without buffer overflow", () => {
  const dir = initTempGitRepo("ske-v052-ignored-");
  try {
    writeFileSync(join(dir, ".gitignore"), "fake_node_modules/\n", "utf8");
    writeFileSync(join(dir, "README.md"), "# Temp\n", "utf8");
    runGit(dir, ["add", ".gitignore", "README.md"]);
    runGit(dir, ["commit", "-m", "chore: baseline"]);

    const fakeNm = join(dir, "fake_node_modules");
    mkdirSync(fakeNm, { recursive: true });
    for (let i = 0; i < 350; i += 1) {
      writeFileSync(join(fakeNm, `pkg-file-${i}.js`), `module.exports = ${i};\n`, "utf8");
    }

    const res = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.equal(res.stderr, "", "stderr must be empty for --json");
    assert.ok(Buffer.byteLength(res.stdout, "utf8") < 50 * 1024, "verify --json output must stay under 50 KB");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.guard.ok, true, `expected guard.ok=true, got errors: ${JSON.stringify(parsed.guard.errors)}`);
    assert.equal(parsed.guard.errors.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v0.5.2 fix 2: verify slices stderrSnippet/stdoutSnippet from tail", () => {
  const dir = initTempGitRepo("ske-v052-tail-");
  try {
    const marker = "FINAL_COMPILER_ERROR_MARKER";
    const noisyScript = [
      "for (let i = 1; i <= 100; i++) console.error('Compiling crate_' + i + ' v0.1.0');",
      `console.error('${marker}: type mismatch on line 42');`,
      "process.exit(1);",
    ].join(" ");
    const cfg = {
      version: 1,
      tier: "standard",
      mode: "local",
      steered: true,
      commands: {
        test: `${JSON.stringify(process.execPath)} -e ${JSON.stringify(noisyScript)}`,
      },
    };
    writeFileSync(join(dir, "ske.config.json"), `${JSON.stringify(cfg, null, 2)}\n`, "utf8");
    runGit(dir, ["add", "ske.config.json"]);
    runGit(dir, ["commit", "-m", "chore: baseline"]);

    const res = runSke(dir, ["verify", "--root", dir, "--json"]);
    assert.equal(res.status, 1);
    assert.equal(res.stderr, "", "stderr must be empty for --json");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.commands.ok, false);
    const cmdRes = parsed.commands.results[0];
    const snippet = cmdRes.stderrSnippet || cmdRes.stdoutSnippet || "";
    assert.ok(snippet.includes("...[truncated head]..."), "snippet must indicate head truncation");
    assert.ok(snippet.includes(marker), `tail snippet must contain ${marker}, got: ${snippet}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v0.5.2 fix 3: brownfield tracked .handoff/ still excludes SKE files in local mode", () => {
  const dir = initTempGitRepo("ske-v052-handoff-");
  try {
    const handoffDir = join(dir, ".handoff");
    mkdirSync(handoffDir, { recursive: true });
    const originalReadme = "# Existing Team Handoff Notes\n\nKeep me untouched.\n";
    writeFileSync(join(handoffDir, "README.md"), originalReadme, "utf8");
    runGit(dir, ["add", ".handoff/README.md"]);
    runGit(dir, ["commit", "-m", "chore: baseline with tracked .handoff"]);

    const res = runSke(dir, ["init", dir, "--tier", "standard", "--mode", "local", "--json"]);
    assert.equal(res.status, 0, `ske init failed: ${res.stderr || res.stdout}`);
    assert.equal(res.stderr, "", "stderr must be empty for --json");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);

    assert.equal(readFileSync(join(handoffDir, "README.md"), "utf8"), originalReadme);

    const status = runGit(dir, ["status", "--short"]);
    for (const rel of [
      ".handoff/STATE.md",
      ".handoff/LOG.md",
      ".handoff/PLAN.md",
      ".handoff/DISCOVERY.md",
    ]) {
      assert.ok(!status.includes(rel), `git status should not list untracked ${rel}, got:\n${status}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v0.5.2 fix 4: non-empty root SECURITY.md satisfies security core doc", () => {
  const dir = initTempGitRepo("ske-v052-security-");
  try {
    writeFileSync(
      join(dir, "ske.config.json"),
      `${JSON.stringify({ version: 1, tier: "standard", mode: "local", steered: true }, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(join(dir, "SECURITY.md"), "# Security Policy\n\nReport issues privately.\n", "utf8");
    runGit(dir, ["add", "ske.config.json", "SECURITY.md"]);
    runGit(dir, ["commit", "-m", "chore: baseline with root SECURITY.md"]);

    const docsRes = runSke(dir, ["docs", "status", dir, "--json"]);
    assert.equal(docsRes.status, 0, `ske docs status failed: ${docsRes.stderr || docsRes.stdout}`);
    assert.equal(docsRes.stderr, "", "stderr must be empty for --json");
    const docsJson = JSON.parse(docsRes.stdout);
    assert.ok(!docsJson.missingCore.includes("docs/SECURITY.md"), "docs/SECURITY.md must not be reported missing");
    assert.ok(!docsJson.missingCore.includes("SECURITY.md"), "SECURITY.md must not be reported missing");
    assert.ok(!docsJson.errors.some((e) => e.includes("SECURITY.md")), `unexpected SECURITY.md error: ${JSON.stringify(docsJson.errors)}`);

    const nextRes = runSke(dir, ["next", dir, "--json"]);
    assert.equal(nextRes.status, 0, `ske next failed: ${nextRes.stderr || nextRes.stdout}`);
    assert.equal(nextRes.stderr, "", "stderr must be empty for --json");
    const nextJson = JSON.parse(nextRes.stdout);
    assert.ok(!nextJson.blockers.some((b) => b.includes("SECURITY.md")), `unexpected SECURITY.md blocker: ${JSON.stringify(nextJson.blockers)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v0.5.2 fix 5: ske init emits monorepo note when apps/ is present", () => {
  const dir = initTempGitRepo("ske-v052-monorepo-");
  try {
    mkdirSync(join(dir, "apps", "web"), { recursive: true });
    writeFileSync(join(dir, "apps", "web", "package.json"), JSON.stringify({ name: "web", scripts: { test: "echo ok" } }), "utf8");
    runGit(dir, ["add", "apps/web/package.json"]);
    runGit(dir, ["commit", "-m", "chore: monorepo baseline"]);

    const res = runSke(dir, ["init", dir, "--tier", "standard", "--mode", "local", "--json"]);
    assert.equal(res.status, 0, `ske init failed: ${res.stderr || res.stdout}`);
    assert.equal(res.stderr, "", "stderr must be empty for --json");
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(Array.isArray(parsed.notes) && parsed.notes.length > 0, "expected notes array for monorepo layout");
    assert.ok(
      parsed.notes.some((n) => /root/i.test(n) && /commands\.verify/i.test(n)),
      `expected root-only auto-detection note mentioning commands.verify, got: ${JSON.stringify(parsed.notes)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
