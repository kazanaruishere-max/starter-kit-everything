import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKE_CLI = join(REPO_ROOT, "scripts/ske.mjs");

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

function makeTempRepo() {
  const root = mkdtempSync(join(tmpdir(), "ske-mcp-"));
  git(root, ["init", "-b", "main"]);
  git(root, ["config", "user.name", "SKE Test"]);
  git(root, ["config", "user.email", "ske-test@example.com"]);
  writeRel(root, "package.json", JSON.stringify({
    name: "mcp-fixture-app",
    version: "1.0.0",
    type: "module",
    scripts: { test: "node --test" },
  }, null, 2));
  writeRel(root, "src/auth.mjs", "export function verifyToken(token) { return Boolean(token); }\n");
  writeRel(root, "src/server.mjs", 'import { verifyToken } from "./auth.mjs";\nexport function handle(t) { return verifyToken(t); }\n');
  writeRel(root, "tests/auth.test.mjs", 'import assert from "node:assert/strict";\nimport { verifyToken } from "../src/auth.mjs";\nassert.equal(verifyToken("ok"), true);\n');
  writeRel(root, ".agents/skills/verify/SKILL.md", "---\nname: verify\ndescription: Verify project changes.\n---\n# Verify\n");
  writeRel(root, "docs/registry/capabilities.json", JSON.stringify({
    capabilities: [
      {
        id: "verify",
        version: "1.0.0",
        category: "testing",
        description: "Run deterministic verification commands.",
        inputs: ["repoRoot"],
        outputs: ["verificationReport"],
        permissions: { filesystem: "read", shell: "read-only" },
        verification: { required: true },
        source: ".agents/skills/verify/SKILL.md",
      },
    ],
  }, null, 2));
  git(root, ["add", "."]);
  git(root, ["commit", "-m", "initial fixture"]);
  const baseCommit = git(root, ["rev-parse", "HEAD"]);
  return { root, baseCommit };
}

class McpTestClient {
  constructor(root) {
    this.proc = spawn(process.execPath, [SKE_CLI, "mcp", root], {
      cwd: REPO_ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.stdoutBuf = "";
    this.stderrBuf = "";
    this.pending = new Map();
    this.rawLines = [];

    this.proc.stdout.setEncoding("utf8");
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (chunk) => {
      this.stderrBuf += chunk;
    });
    this.proc.stdout.on("data", (chunk) => {
      this.stdoutBuf += chunk;
      let nl = this.stdoutBuf.indexOf("\n");
      while (nl !== -1) {
        const line = this.stdoutBuf.slice(0, nl).trim();
        this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
        if (line) {
          this.rawLines.push(line);
          const msg = JSON.parse(line);
          if (Object.prototype.hasOwnProperty.call(msg, "id") && this.pending.has(msg.id)) {
            const { resolve: res } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            res(msg);
          }
        }
        nl = this.stdoutBuf.indexOf("\n");
      }
    });
  }

  sendRaw(obj) {
    this.proc.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  request(id, method, params) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`Timeout waiting for response to ${method} (id=${id}); stderr=${this.stderrBuf}`));
      }, 5000);
      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          res(msg);
        },
      });
      this.sendRaw({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) });
    });
  }

  close() {
    return new Promise((res) => {
      this.proc.once("close", (code, signal) => res({ code, signal }));
      this.proc.stdin.end();
    });
  }
}

test("ske mcp handles lifecycle, tools/list, tools/call with provenance, errors, and clean shutdown", async () => {
  const { root, baseCommit } = makeTempRepo();
  const client = new McpTestClient(root);
  try {
    // 1. initialize
    const init = await client.request(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    });
    assert.equal(init.jsonrpc, "2.0");
    assert.equal(init.id, 1);
    assert.equal(init.result.protocolVersion, "2024-11-05");
    assert.ok(init.result.capabilities && typeof init.result.capabilities.tools === "object");
    assert.equal(init.result.serverInfo.name, "ske-mcp");
    assert.ok(init.result.serverInfo.version);

    // 2. notifications/initialized must not emit any response
    const lineCountBeforeNotif = client.rawLines.length;
    client.sendRaw({ jsonrpc: "2.0", method: "notifications/initialized" });
    const ping = await client.request(2, "ping");
    assert.deepEqual(ping.result, {});
    assert.equal(client.rawLines.length, lineCountBeforeNotif + 1);

    // 3. tools/list exposes all expected SKE tools with valid inputSchema
    const list = await client.request(3, "tools/list");
    const tools = list.result.tools;
    assert.ok(Array.isArray(tools));
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "ske_adopt",
      "ske_capabilities",
      "ske_check",
      "ske_context",
      "ske_docs_status",
      "ske_guard_check",
      "ske_handoff_done",
      "ske_handoff_start",
      "ske_handoff_status",
      "ske_handoff_sync",
      "ske_impact",
      "ske_next",
      "ske_review_diff",
      "ske_scan",
      "ske_secret_scan",
      "ske_verify",
    ]);
    for (const tool of tools) {
      assert.equal(tool.inputSchema.type, "object");
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.equal(typeof tool.inputSchema.properties, "object");
    }

    // 4. ske_capabilities returns structured registry
    const capRes = await client.request(4, "tools/call", {
      name: "ske_capabilities",
      arguments: {},
    });
    assert.equal(capRes.result.isError, undefined);
    assert.equal(capRes.result.structuredContent.ok, true);
    assert.equal(capRes.result.structuredContent.count, 1);
    assert.equal(capRes.result.structuredContent.capabilities[0].id, "verify");

    // 5. ske_scan followed by ske_context returns structured output with provenance
    const scanRes = await client.request(5, "tools/call", {
      name: "ske_scan",
      arguments: { full: true },
    });
    assert.equal(scanRes.result.isError, undefined);
    assert.equal(scanRes.result.structuredContent.stats.mode, "full");

    const ctxRes = await client.request(6, "tools/call", {
      name: "ske_context",
      arguments: { task: "verifyToken auth", budget: 1500 },
    });
    assert.equal(ctxRes.result.isError, undefined);
    const ctx = ctxRes.result.structuredContent;
    assert.equal(ctx.ok, true);
    assert.equal(ctx.budgetTokens, 1500);
    assert.ok(ctx.facts.length > 0, "expected matching facts for verifyToken auth");
    assert.ok(ctx.facts.every((f) => f.provenance && f.provenance.extractor), "every fact must carry provenance");
    assert.match(ctxRes.result.content[0].text, /prov:/);

    // 6. ske_impact returns reverse dependencies
    const impactRes = await client.request(7, "tools/call", {
      name: "ske_impact",
      arguments: { files: ["src/auth.mjs"] },
    });
    assert.equal(impactRes.result.isError, undefined);
    assert.equal(impactRes.result.structuredContent.ok, true);
    assert.deepEqual(impactRes.result.structuredContent.directDependents, ["src/server.mjs", "tests/auth.test.mjs"]);

    // 7. ske_adopt runs read-only audit
    const adoptRes = await client.request(8, "tools/call", {
      name: "ske_adopt",
      arguments: {},
    });
    assert.equal(adoptRes.result.isError, undefined);
    assert.equal(adoptRes.result.structuredContent.readOnly, true);

    // 8. invalid arguments and unknown tool return JSON-RPC errors without crashing server
    const badArgs = await client.request(9, "tools/call", {
      name: "ske_context",
      arguments: { task: "   ", budget: -5 },
    });
    assert.equal(badArgs.error.code, -32602);
    assert.match(badArgs.error.message, /task/);

    const badGuardFlag = await client.request(10, "tools/call", {
      name: "ske_guard_check",
      arguments: { packetPath: "packet.json", approveTierC: true },
    });
    assert.equal(badGuardFlag.error.code, -32602);
    assert.match(badGuardFlag.error.message, /approveTierC/);

    const badBranchFlag = await client.request(101, "tools/call", {
      name: "ske_guard_check",
      arguments: { packetPath: "packet.json", allowProtectedBranch: true },
    });
    assert.equal(badBranchFlag.error.code, -32602);
    assert.match(badBranchFlag.error.message, /allowProtectedBranch/);

    const unknownTool = await client.request(11, "tools/call", {
      name: "ske_nonexistent",
      arguments: {},
    });
    assert.equal(unknownTool.error.code, -32602);
    assert.match(unknownTool.error.message, /Unknown tool/);

    // Server still responds cleanly after errors (and guard path traversal is rejected)
    const traversal = await client.request(12, "tools/call", {
      name: "ske_guard_check",
      arguments: { packetPath: "../outside.json", baseCommit },
    });
    assert.equal(traversal.error.code, -32602);

    const finalPing = await client.request(13, "ping");
    assert.deepEqual(finalPing.result, {});

    // 9. Clean shutdown on stdin EOF, logs confined to stderr
    const { code } = await client.close();
    assert.equal(code, 0);
    assert.match(client.stderrBuf, /\[ske-mcp\] started stdio server/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
