// v0.5.0 Phase 1 regression tests:
// - schemaVersion: 1 and stderrBytes: 0 on all 8 unified --json commands
// - lean scripts/ske.mjs router (< 500 lines, no process.exit() on normal output path)
// - scripts/io-utils.mjs exports core helpers and orphan scripts/intel/benchmark.mjs is gone
// - audit --summary reports orphans=0

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as ioUtils from "../scripts/io-utils.mjs";
import * as initModule from "../scripts/init.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_CLI = join(REPO_ROOT, "scripts", "ske.mjs");

function runSke(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], { cwd, encoding: "utf8" });
}

test("Phase 1: all 8 unified --json commands emit schemaVersion: 1 and 0 bytes on stderr", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ske-v05-p1-"));
  try {
    const initRes = runSke(["init", tmp, "--mode", "local", "--profile", "standard"]);
    assert.equal(initRes.status, 0, initRes.stdout + initRes.stderr);

    const commands = [
      ["next", tmp, "--json"],
      ["detect", tmp, "--json"],
      ["preflight", tmp, "--json"],
      ["list", tmp, "--json"],
      ["docs", "status", tmp, "--json"],
      ["task", "list", "--root", tmp, "--json"],
      ["task", "summary", "--root", tmp, "--json"],
      ["adopt", tmp, "--json"],
    ];

    for (const args of commands) {
      const res = runSke(args);
      assert.equal(res.stderr.length, 0, `expected 0 stderr bytes for ske ${args.join(" ")}, got: ${res.stderr}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(
        parsed.schemaVersion,
        1,
        `expected schemaVersion === 1 for ske ${args.join(" ")}, got: ${parsed.schemaVersion}`,
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Phase 1: scripts/ske.mjs is a lean router without process.exit()", () => {
  const src = readFileSync(SKE_CLI, "utf8");
  const lines = src.split(/\r?\n/).length;
  assert.ok(lines < 500, `expected scripts/ske.mjs < 500 lines, got ${lines}`);
  assert.ok(!/\bprocess\.exit\s*\(/.test(src), "scripts/ske.mjs must not call process.exit()");
});

test("Phase 1: scripts/io-utils.mjs exports core helpers and init.mjs re-exports them", () => {
  const requiredExports = [
    "writeFileAtomic",
    "sha256Content",
    "MANIFEST_REL",
    "computeExcludeEntries",
    "getFileOwnership",
    "getRequiredProjectFiles",
    "VALID_MODES",
    "VALID_PRESETS",
    "VALID_PROFILES",
    "BASE_PROJECT_FILES",
    "OPERATOR_OWNED_STARTER_FILES",
  ];
  for (const name of requiredExports) {
    assert.ok(name in ioUtils, `scripts/io-utils.mjs must export ${name}`);
    assert.equal(initModule[name], ioUtils[name], `scripts/init.mjs must re-export ${name} from io-utils.mjs`);
  }
  assert.ok(!existsSync(join(REPO_ROOT, "scripts/intel/benchmark.mjs")), "orphan scripts/intel/benchmark.mjs must be removed");
});

test("Phase 1: ske audit . --summary reports orphans=0", () => {
  const res = runSke(["audit", ".", "--summary"]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /\borphans=0\b/, `expected orphans=0 in audit summary, got:\n${res.stdout}`);
});
