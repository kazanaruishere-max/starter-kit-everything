import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function makeTempDir(prefix = "ske-beta-test-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runCli(args, cwd = tmpdir()) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function snapshotTree(root) {
  const entries = [];
  function walk(dir, relBase = "") {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        entries.push({ rel: `${rel}/`, type: "dir" });
        walk(full, rel);
      } else {
        const st = statSync(full);
        const content = readFileSync(full, "utf8");
        entries.push({ rel, type: "file", size: st.size, content });
      }
    }
  }
  walk(root);
  return entries;
}

test("bin entrypoint has #!/usr/bin/env node shebang and LF line endings", () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(typeof pkg.bin?.ske, "string");
  const binPath = resolve(REPO_ROOT, pkg.bin.ske);
  const content = readFileSync(binPath, "utf8");
  assert.equal(content.startsWith("#!/usr/bin/env node\n"), true);
  assert.equal(content.includes("\r\n"), false);
});

test("ske check auto-detects project mode and passes for lite, standard, strict tiers", () => {
  for (const tier of ["lite", "standard", "strict"]) {
    const target = makeTempDir(`ske-check-${tier}-`);
    try {
      const initRes = runCli(["init", target, "--tier", tier], tmpdir());
      assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

      if (tier === "strict") {
        // Strict tier blocks TBD-VERIFY in VERIFY.md until tailored.
        writeFileSync(join(target, "VERIFY.md"), "# Verified\nAll commands verified.\n", "utf8");
      }

      const checkRes = runCli(["check", target], tmpdir());
      assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);
      assert.match(checkRes.stdout, /check: mode=project/);
      assert.match(checkRes.stdout, new RegExp(`tier=${tier}`));
      assert.match(checkRes.stdout, /SKE check OK:/);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  }
});

test("ske check project mode fails with remediation when required tier file is deleted", () => {
  const target = makeTempDir("ske-check-missing-");
  try {
    const initRes = runCli(["init", target, "--tier", "strict"], tmpdir());
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    rmSync(join(target, "docs/project/task-packet-template.md"));

    const checkRes = runCli(["check", target], tmpdir());
    assert.equal(checkRes.status, 1);
    assert.match(checkRes.stdout, /Missing required project file for tier 'strict': docs\/project\/task-packet-template\.md/);
    assert.match(checkRes.stdout, /Fix: re-run 'ske init/);
    assert.doesNotMatch(checkRes.stderr + checkRes.stdout, /\bat\s+\S+:\d+:\d+/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("ske check --mode template passes on SKE repo and fails on thin ske init project", () => {
  const repoCheck = runCli(["check", "--mode", "template", REPO_ROOT], tmpdir());
  assert.equal(repoCheck.status, 0, repoCheck.stderr || repoCheck.stdout);
  assert.match(repoCheck.stdout, /check: mode=template/);

  const target = makeTempDir("ske-check-tpl-fail-");
  try {
    const initRes = runCli(["init", target, "--tier", "lite"], tmpdir());
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);

    const tplCheck = runCli(["check", "--mode", "template", target], tmpdir());
    assert.equal(tplCheck.status, 1);
    assert.match(tplCheck.stdout, /check: mode=template/);
    assert.match(tplCheck.stdout, /Missing required file:/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("ske check rejects invalid --mode and nonexistent target with clear message", () => {
  const badMode = runCli(["check", "--mode", "bogus"], tmpdir());
  assert.equal(badMode.status, 2);
  assert.match(badMode.stderr, /invalid --mode 'bogus'/);
  assert.doesNotMatch(badMode.stderr, /\bat\s+\S+:\d+:\d+/);

  const missingDir = join(tmpdir(), `ske-does-not-exist-${Date.now()}`);
  const badDir = runCli(["check", missingDir], tmpdir());
  assert.equal(badDir.status, 2);
  assert.match(badDir.stderr, /target directory does not exist/);
  assert.match(badDir.stderr, /Fix:/);
  assert.doesNotMatch(badDir.stderr, /\bat\s+\S+:\d+:\d+/);
});

test("ske guard without --packet exits 2 with cause, example, template path, and no stack trace", () => {
  const res = runCli(["guard"], tmpdir());
  assert.equal(res.status, 2);
  assert.match(res.stderr, /missing required flag --packet/);
  assert.match(res.stderr, /Example:/);
  assert.match(res.stderr, /docs\/project\/task-packet-template\.md/);
  assert.doesNotMatch(res.stderr, /\bat\s+\S+:\d+:\d+/);
});

test("--help exits 0 for top-level CLI and all main subcommands", () => {
  const top = runCli(["--help"], tmpdir());
  assert.equal(top.status, 0, top.stderr || top.stdout);
  assert.match(top.stdout, /Usage: ske <command>/);

  const subcommands = [
    "init",
    "check",
    "guard",
    "preflight",
    "secret-scan",
    "audit",
    "scan",
    "context",
    "impact",
    "adopt",
    "e2e",
    "capabilities",
    "detect",
    "sync",
    "hooks",
    "upgrade",
    "mcp",
  ];
  for (const sub of subcommands) {
    const res = runCli([sub, "--help"], tmpdir());
    assert.equal(res.status, 0, `${sub} --help exited ${res.status}: ${res.stderr}`);
    assert.match(res.stdout, /Usage: ske /, `${sub} --help missing Usage line`);
    const shortRes = runCli([sub, "-h"], tmpdir());
    assert.equal(shortRes.status, 0, `${sub} -h exited ${shortRes.status}`);
  }
});

test("re-running ske init preserves user-edited files without --force", () => {
  const target = makeTempDir("ske-init-rerun-");
  try {
    const first = runCli(["init", target, "--preset", "standard"], tmpdir());
    assert.equal(first.status, 0, first.stderr || first.stdout);

    const customAgents = "# My Custom Agents Instructions\nDo not overwrite.\n";
    writeFileSync(join(target, "AGENTS.md"), customAgents, "utf8");

    const second = runCli(["init", target, "--preset", "standard", "--json"], tmpdir());
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const json = JSON.parse(second.stdout);
    assert.equal(json.created.length, 0);
    assert.equal(json.overwritten.length, 0);
    assert.equal(json.skipped.includes("AGENTS.md"), true);
    assert.equal(readFileSync(join(target, "AGENTS.md"), "utf8"), customAgents);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("ske init rejects target path pointing to an existing regular file without stack trace", () => {
  const base = makeTempDir("ske-init-file-");
  try {
    const filePath = join(base, "not-a-dir.txt");
    writeFileSync(filePath, "hello", "utf8");
    const res = runCli(["init", filePath, "--preset", "minimal"], tmpdir());
    assert.equal(res.status, 1);
    assert.match(res.stderr, /not a directory/);
    assert.doesNotMatch(res.stderr, /\bat\s+\S+:\d+:\d+/);
    assert.equal(readFileSync(filePath, "utf8"), "hello");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("paths with spaces and simple Unicode work in init, check, secret-scan, and preflight", () => {
  const base = makeTempDir("ske-unicode-");
  const target = join(base, "proyek café spasi");
  try {
    const initRes = runCli(["init", target, "--tier", "strict"], tmpdir());
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    assert.equal(existsSync(join(target, "ske.config.json")), true);
    writeFileSync(join(target, "VERIFY.md"), "# Verification\n\nAll checks configured.\n", "utf8");

    const checkRes = runCli(["check", target], tmpdir());
    assert.equal(checkRes.status, 0, checkRes.stderr || checkRes.stdout);

    const checkFlagRes = runCli(["check", "--root", target], tmpdir());
    assert.equal(checkFlagRes.status, 0, checkFlagRes.stderr || checkFlagRes.stdout);

    const secRes = runCli(["secret-scan", "--root", target], tmpdir());
    assert.equal(secRes.status, 0, secRes.stderr || secRes.stdout);

    const preRes = runCli(["preflight", "--root", target], tmpdir());
    assert.equal(preRes.status, 1, preRes.stderr || preRes.stdout);
    assert.match(preRes.stdout, /preflight: BLOCKED/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("read-only commands (check, secret-scan, preflight, audit) do not modify target repo files", () => {
  const target = makeTempDir("ske-readonly-");
  try {
    const initRes = runCli(["init", target, "--tier", "strict"], tmpdir());
    assert.equal(initRes.status, 0, initRes.stderr || initRes.stdout);
    writeFileSync(join(target, "VERIFY.md"), "# Verification\n\nAll checks configured.\n", "utf8");

    const before = snapshotTree(target);

    assert.equal(runCli(["check", target], tmpdir()).status, 0);
    assert.equal(runCli(["secret-scan", "--root", target], tmpdir()).status, 0);
    assert.equal(runCli(["preflight", "--root", target], tmpdir()).status, 1);
    assert.equal(runCli(["audit", "--root", target], tmpdir()).status, 0);

    const after = snapshotTree(target);
    assert.deepEqual(after, before);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test("ske init --help documents --mode and --tier without legacy presets; npm pack includes task-packet.example.json", () => {
  const initHelp = runCli(["init", "--help"], tmpdir());
  assert.equal(initHelp.status, 0, initHelp.stderr || initHelp.stdout);
  assert.match(initHelp.stdout, /--mode <local\|team>/);
  assert.match(initHelp.stdout, /--tier <lite\|standard\|strict>/);
  assert.doesNotMatch(initHelp.stdout, /--profile|--preset|hackathon|robotics/);

  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const pack = spawnSync(npmCmd, ["pack", "--dry-run", "--json"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  assert.equal(pack.status, 0, pack.stderr || pack.stdout);
  const info = JSON.parse(pack.stdout);
  const files = (Array.isArray(info) ? info[0] : info).files.map((f) => f.path.replaceAll("\\", "/"));
  assert.ok(files.includes("docs/project/task-packet.example.json"), "tarball missing docs/project/task-packet.example.json");
  assert.ok(files.includes("GEMINI.md"), "tarball missing GEMINI.md");
});
