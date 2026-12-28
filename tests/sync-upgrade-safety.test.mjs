import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, ...rel.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function readNormalized(p) {
  return readFileSync(p, "utf8").replace(/\r\n/g, "\n");
}

function makeSyncFixture() {
  const root = mkdtempSync(join(tmpdir(), "ske-sync-safe-"));
  writeRel(
    root,
    ".agents/skills/demo/SKILL.md",
    "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo v1\n",
  );
  return root;
}

test("sync safety: idempotent, supports --dry-run, preserves hand-edited copies unless --force", () => {
  const root = makeSyncFixture();
  try {
    // 1. Dry-run does not create files
    const dry = runSke(["sync", root, "--dry-run"]);
    assert.equal(dry.status, 0, dry.stderr || dry.stdout);
    assert.match(dry.stdout, /\(dry-run\)/);
    assert.equal(existsSync(join(root, ".claude/skills/demo/SKILL.md")), false);

    // 2. First sync generates copy + manifest
    const first = runSke(["sync", root]);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    assert.match(first.stdout, /written=1/);
    assert.equal(existsSync(join(root, ".claude/skills/demo/SKILL.md")), true);

    // 3. Repeated sync is idempotent (written=0, unchanged=1)
    const second = runSke(["sync", root]);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.match(second.stdout, /written=0, unchanged=1, removed=0, conflicts=0/);

    // 4. Canonical update refreshes untouched generated copy cleanly
    const v2 = "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo v2\n";
    writeRel(root, ".agents/skills/demo/SKILL.md", v2);
    const update = runSke(["sync", root]);
    assert.equal(update.status, 0, update.stderr || update.stdout);
    assert.match(update.stdout, /written=1, unchanged=0, removed=0, conflicts=0/);
    assert.equal(readFileSync(join(root, ".claude/skills/demo/SKILL.md"), "utf8"), v2);

    // 5. Hand-edited generated file must NOT be silently overwritten without --force
    const userEdit = "---\nname: demo\ndescription: User edited copy\n---\n\n# My custom note\n";
    writeRel(root, ".claude/skills/demo/SKILL.md", userEdit);
    const v3 = "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo v3\n";
    writeRel(root, ".agents/skills/demo/SKILL.md", v3);

    const conflict = runSke(["sync", root]);
    assert.equal(conflict.status, 1, "hand-edited generated file must report conflict");
    assert.match(conflict.stderr, /CONFLICT/);
    assert.equal(readFileSync(join(root, ".claude/skills/demo/SKILL.md"), "utf8"), userEdit);

    // 6. Custom unmanaged file in generated dir must be preserved
    writeRel(root, ".claude/skills/custom-note.md", "keep me");

    // 7. Explicit --force overwrites hand-edited managed copy, preserves custom unmanaged file
    const forced = runSke(["sync", root, "--force"]);
    assert.equal(forced.status, 0, forced.stderr || forced.stdout);
    assert.equal(readFileSync(join(root, ".claude/skills/demo/SKILL.md"), "utf8"), v3);
    assert.equal(readFileSync(join(root, ".claude/skills/custom-note.md"), "utf8"), "keep me");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("upgrade safety: dry-run default, skips operator-owned and local-modified files, preserves custom files", () => {
  const root = mkdtempSync(join(tmpdir(), "ske-upgrade-safe-"));
  try {
    git(root, ["init", "-b", "main"]);
    git(root, ["config", "user.name", "SKE Test"]);
    git(root, ["config", "user.email", "ske-test@example.com"]);

    writeRel(
      root,
      "ske.config.json",
      JSON.stringify({
        version: 1,
        profile: "mvp",
        steered: false,
        preset: "standard",
        upgrade: {
          sourceRef: "upstream/main",
          operatorOwned: ["docs/custom-owned.md"],
        },
      }, null, 2),
    );
    writeRel(root, "AGENTS.md", "# AGENTS v1\n");
    writeRel(root, "docs/shared.md", "# shared v1\n");
    writeRel(root, "docs/custom-owned.md", "# owner v1\n");
    writeRel(root, "my-app/custom.txt", "custom project file\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "v1"]);
    const baseSha = git(root, ["rev-parse", "HEAD"]);

    // Simulate upstream/main ref with updates to AGENTS.md, docs/shared.md, and operator-owned file.
    git(root, ["checkout", "-b", "upstream-sim"]);
    writeRel(root, "AGENTS.md", "# AGENTS v2\n");
    writeRel(root, "docs/shared.md", "# shared v2\n");
    writeRel(root, "docs/custom-owned.md", "# owner upstream v2\n");
    git(root, ["add", "."]);
    git(root, ["commit", "-m", "upstream v2"]);
    const upstreamSha = git(root, ["rev-parse", "HEAD"]);
    git(root, ["update-ref", "refs/remotes/upstream/main", upstreamSha]);

    // Return to base v1 on main and create a local uncommitted edit in docs/shared.md.
    git(root, ["checkout", "-B", "main", baseSha]);
    writeRel(root, "docs/shared.md", "# shared LOCAL EDIT\n");

    // 1. Default dry-run must not modify any file.
    const dry = runSke(["upgrade", "--root", root]);
    assert.equal(dry.status, 0, dry.stderr || dry.stdout);
    assert.match(dry.stdout, /SKIP \(operator-owned\): docs\/custom-owned\.md/);
    assert.match(dry.stdout, /CONFLICT \(local-modified.*docs\/shared\.md/);
    assert.match(dry.stdout, /WOULD UPDATE: AGENTS\.md/);
    assert.equal(readNormalized(join(root, "AGENTS.md")), "# AGENTS v1\n");
    assert.equal(readNormalized(join(root, "docs/shared.md")), "# shared LOCAL EDIT\n");

    // 2. --apply updates non-conflicting AGENTS.md, skips operator-owned & local-modified, preserves custom file.
    const apply = runSke(["upgrade", "--root", root, "--apply"]);
    assert.equal(apply.status, 1, "incomplete upgrade with local-modified conflict must return 1");
    assert.equal(readNormalized(join(root, "AGENTS.md")), "# AGENTS v2\n");
    assert.equal(readNormalized(join(root, "docs/shared.md")), "# shared LOCAL EDIT\n");
    assert.equal(readNormalized(join(root, "docs/custom-owned.md")), "# owner v1\n");
    assert.equal(readNormalized(join(root, "my-app/custom.txt")), "custom project file\n");

    // 3. Explicit --apply --force overwrites the local-modified non-owned file, still skips operator-owned.
    const forced = runSke(["upgrade", "--root", root, "--apply", "--force"]);
    assert.equal(forced.status, 0, forced.stderr || forced.stdout);
    assert.equal(readNormalized(join(root, "docs/shared.md")), "# shared v2\n");
    assert.equal(readNormalized(join(root, "docs/custom-owned.md")), "# owner v1\n");
    assert.equal(readNormalized(join(root, "my-app/custom.txt")), "custom project file\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
