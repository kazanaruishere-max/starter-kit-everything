import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SKE_BIN = join(REPO_ROOT, "scripts", "ske.mjs");
const CLI_OUTPUT_URL = pathToFileURL(join(REPO_ROOT, "scripts", "cli-output.mjs")).href;

function runNode(args, options = {}) {
  return spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
}

test("stdout flush regression: ske list --json and secret-scan . --json emit intact JSON with stderrBytes 0", () => {
  const listRes = runNode([SKE_BIN, "list", "--json"]);
  assert.equal(listRes.status, 0, listRes.stderr);
  assert.equal(Buffer.byteLength(listRes.stderr, "utf8"), 0);
  const listBytes = Buffer.byteLength(listRes.stdout, "utf8");
  assert.ok(listBytes > 8192, `expected ske list --json > 8192 bytes, got ${listBytes}`);
  const listJson = JSON.parse(listRes.stdout);
  assert.equal(listJson.ok, true);
  assert.ok(Array.isArray(listJson.packs) && listJson.packs.length >= 6);
  assert.ok(Array.isArray(listJson.profiles) && listJson.profiles.length >= 16);

  const scanRes = runNode([SKE_BIN, "secret-scan", ".", "--json"]);
  assert.equal(scanRes.status, 0, scanRes.stderr);
  assert.equal(Buffer.byteLength(scanRes.stderr, "utf8"), 0);
  const scanJson = JSON.parse(scanRes.stdout);
  assert.equal(scanJson.schemaVersion, 1);
  assert.equal(scanJson.ok, true);
});

test("stdout flush regression: emitJsonResult flushes > 32 KB JSON payload with process.exitCode", () => {
  const scriptOk = [
    `import { emitJsonResult } from ${JSON.stringify(CLI_OUTPUT_URL)};`,
    `const items = Array.from({ length: 400 }, (_, i) => ({`,
    `  index: i,`,
    `  label: "entry-" + String(i).padStart(4, "0"),`,
    `  padding: "x".repeat(80),`,
    `}));`,
    `emitJsonResult({ ok: true, count: items.length, items });`,
    `process.exitCode = 0;`,
  ].join("\n");

  const okRes = runNode(["--input-type=module", "-e", scriptOk]);
  assert.equal(okRes.status, 0, okRes.stderr);
  assert.equal(Buffer.byteLength(okRes.stderr, "utf8"), 0);
  const okBytes = Buffer.byteLength(okRes.stdout, "utf8");
  assert.ok(okBytes > 32 * 1024, `expected payload > 32768 bytes, got ${okBytes}`);
  const okDoc = JSON.parse(okRes.stdout);
  assert.equal(okDoc.schemaVersion, 1);
  assert.equal(okDoc.ok, true);
  assert.equal(okDoc.count, 400);
  assert.equal(okDoc.items[399].label, "entry-0399");

  const scriptErr = [
    `import { emitJsonError } from ${JSON.stringify(CLI_OUTPUT_URL)};`,
    `emitJsonError("FLUSH_CHECK_ERR", "synthetic error payload", { detail: "y".repeat(35000) });`,
    `process.exitCode = 1;`,
  ].join("\n");

  const errRes = runNode(["--input-type=module", "-e", scriptErr]);
  assert.equal(errRes.status, 1, errRes.stderr);
  assert.equal(Buffer.byteLength(errRes.stderr, "utf8"), 0);
  assert.ok(Buffer.byteLength(errRes.stdout, "utf8") > 32 * 1024);
  const errDoc = JSON.parse(errRes.stdout);
  assert.equal(errDoc.schemaVersion, 1);
  assert.equal(errDoc.ok, false);
  assert.equal(errDoc.errorCode, "FLUSH_CHECK_ERR");
  assert.equal(errDoc.detail.length, 35000);
});

test("stdout flush regression: ske.mjs and cli-output.mjs do not call process.exit(", () => {
  for (const rel of ["scripts/ske.mjs", "scripts/cli-output.mjs"]) {
    const src = readFileSync(join(REPO_ROOT, rel), "utf8");
    assert.equal(src.includes("process.exit("), false, `${rel} must not call process.exit(`);
  }
});
