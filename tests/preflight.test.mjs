import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { evaluatePreflight } from "../scripts/preflight.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), "ske-preflight-test-"));
}

function runCli(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SKE_CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

test("BLOCKED when HIGH item is open", () => {
  const root = makeTempDir();
  try {
    writeRel(
      root,
      ".handoff/DISCOVERY.md",
      `# Pre-Flight Discovery

| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | What is out of scope? | none | open | TBD |
| D-002 | MEDIUM | Test strategy? | Run npm test | answered | Run npm test |
`,
    );
    const res = evaluatePreflight(root);
    assert.equal(res.status, "BLOCKED");
    assert.equal(res.ok, false);
    assert.equal(res.exitCode, 1);
    assert.equal(res.blockingItems.length, 1);
    assert.equal(res.blockingItems[0].id, "D-001");

    const cli = runCli(["preflight", root, "--json"]);
    assert.equal(cli.status, 1);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.status, "BLOCKED");
    assert.equal(parsed.blockingItems[0].id, "D-001");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("BLOCKED when HIGH item is answered with empty or TBD placeholder", () => {
  const root = makeTempDir();
  try {
    writeRel(
      root,
      ".handoff/DISCOVERY.md",
      `| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | Security constraints? | none | answered | TBD |
| D-002 | HIGH | Runtime boundaries? | none | answered |  |
`,
    );
    const res = evaluatePreflight(root);
    assert.equal(res.status, "BLOCKED");
    assert.equal(res.exitCode, 1);
    assert.equal(res.blockingItems.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PASS_WITH_DEFAULTS when all HIGH answered and MEDIUM is open", () => {
  const root = makeTempDir();
  try {
    writeRel(
      root,
      ".handoff/DISCOVERY.md",
      `| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | Primary goal and non-goals? | none | answered | Build CLI validator only; no UI |
| D-002 | MEDIUM | Error output format? | Match repo style | open | TBD |
| D-003 | LOW | Minor wording? | Existing style | skipped | Existing style |
`,
    );
    const res = evaluatePreflight(root);
    assert.equal(res.status, "PASS_WITH_DEFAULTS");
    assert.equal(res.ok, true);
    assert.equal(res.exitCode, 0);
    assert.equal(res.blockingItems.length, 0);
    assert.equal(res.defaultItems.length, 1);
    assert.equal(res.defaultItems[0].id, "D-002");

    const cli = runCli(["preflight", root, "--json"]);
    assert.equal(cli.status, 0);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.status, "PASS_WITH_DEFAULTS");
    assert.ok(parsed.warnings.length > 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PASS when all HIGH answered and LOW is open or skipped", () => {
  const root = makeTempDir();
  try {
    writeRel(
      root,
      ".handoff/DISCOVERY.md",
      `| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | Scope boundary? | none | answered | Only preflight module and CLI |
| D-002 | MEDIUM | Test command? | npm test | accepted-default | npm test |
| D-003 | LOW | Cosmetic detail A? | Keep default | open |  |
| D-004 | LOW | Cosmetic detail B? | Keep default | skipped | Keep default |
`,
    );
    const res = evaluatePreflight(root);
    assert.equal(res.status, "PASS");
    assert.equal(res.ok, true);
    assert.equal(res.exitCode, 0);
    assert.equal(res.blockingItems.length, 0);
    assert.equal(res.defaultItems.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MISSING returns exit 0 by default and exit 1 with --strict", () => {
  const root = makeTempDir();
  try {
    const cliDefault = runCli(["preflight", root, "--json"]);
    assert.equal(cliDefault.status, 0);
    const parsedDefault = JSON.parse(cliDefault.stdout);
    assert.equal(parsedDefault.status, "MISSING");
    assert.equal(parsedDefault.ok, true);
    assert.equal(parsedDefault.exitCode, 0);

    const cliStrict = runCli(["preflight", root, "--strict", "--json"]);
    assert.equal(cliStrict.status, 1);
    const parsedStrict = JSON.parse(cliStrict.stdout);
    assert.equal(parsedStrict.status, "MISSING");
    assert.equal(parsedStrict.ok, false);
    assert.equal(parsedStrict.exitCode, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("supports custom --file path override", () => {
  const root = makeTempDir();
  try {
    writeRel(
      root,
      "custom/my-discovery.md",
      `| ID | Impact | Question | Default | Status | Decision / Answer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D-001 | HIGH | Safety boundary? | none | answered | Read-only check |
`,
    );
    const cli = runCli(["preflight", root, "--file", "custom/my-discovery.md", "--json"]);
    assert.equal(cli.status, 0);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.status, "PASS");
    assert.equal(parsed.file, "custom/my-discovery.md");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
