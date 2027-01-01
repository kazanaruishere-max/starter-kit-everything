// Zero-dependency MCP server over stdio (Node >=18, ESM).
// Protocol: JSON-RPC 2.0 newline-delimited messages over stdin/stdout.
// All diagnostic logs go to stderr only — stdout is strictly reserved for JSON-RPC messages.

import { spawnSync } from "node:child_process";
import { join, relative, resolve } from "node:path";
import { CLI_JSON_SCHEMA_VERSION } from "./cli-output.mjs";
import { listGitAwareFiles } from "./commands/secret-scan.mjs";
import { evaluateVerify } from "./commands/verify.mjs";
import { inspectProjectDocs } from "./docs-engine.mjs";
import {
  assertSafeFileInRoot,
  BASE_SKIP_DIRS,
  checkSafePathInRoot,
  readPackageVersion,
  SKE_PACKAGE_ROOT,
  toPosix,
  walkFiles,
} from "./fs-safe.mjs";
import {
  doneHandoffTask,
  getHandoffStatus,
  startHandoffTask,
  syncHandoffState,
} from "./handoff-engine.mjs";
import { scanProject } from "./intel/store.mjs";
import { formatContextMarkdown, retrieveContext } from "./intel/context.mjs";
import { analyzeImpact, formatImpactReport } from "./intel/impact.mjs";
import { adoptProject, formatAdoptReport } from "./intel/adopt.mjs";
import { evaluateNext, formatNextReport } from "./next.mjs";
import { loadRegistry } from "./registry.mjs";
import { buildReviewBundle } from "./review-bundle.mjs";
import { evaluateGuard } from "./governance.mjs";
import { scanFilesForSecrets } from "./security.mjs";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const SERVER_INFO = Object.freeze({
  name: "ske-mcp",
  version: readPackageVersion(),
});

export const JSON_RPC_ERRORS = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function assertAllowedKeys(args, allowedKeys, toolName) {
  for (const key of Object.keys(args)) {
    if (!allowedKeys.has(key)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        `Invalid arguments for '${toolName}': unexpected property '${key}'`,
      );
    }
  }
}

function assertInsideRoot(root, relOrAbsPath, fieldName, toolName) {
  const safety = assertSafeFileInRoot(root, relOrAbsPath, {
    allowAbsoluteInside: true,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) {
    throw rpcError(
      JSON_RPC_ERRORS.INVALID_PARAMS,
      `Invalid arguments for '${toolName}': '${fieldName}' ${safety.error}`,
    );
  }
}

function assertRelativeSafePath(root, relPath, fieldName, toolName) {
  const safety = checkSafePathInRoot(root, relPath, {
    allowAbsoluteInside: false,
    mustExist: false,
    rejectSymlink: true,
  });
  if (!safety.ok) {
    throw rpcError(
      JSON_RPC_ERRORS.INVALID_PARAMS,
      `Invalid arguments for '${toolName}': '${fieldName}' ${safety.error}`,
    );
  }
}

function rpcError(code, message, data) {
  const err = new Error(message);
  err.rpcCode = code;
  if (data !== undefined) err.rpcData = data;
  return err;
}

function makeErrorResponse(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error };
}

function makeResultResponse(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function toToolResult(payload, { isError = false, text } = {}) {
  let structured = payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload.schemaVersion === undefined ? { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...payload } : { ...payload })
    : { schemaVersion: CLI_JSON_SCHEMA_VERSION, value: payload };
  if (isError && structured.ok === false) {
    const code = typeof structured.errorCode === "string" ? structured.errorCode : "TOOL_ERROR";
    const msg = typeof structured.error === "string" ? structured.error : "Tool execution failed.";
    if (!structured.errorCode) structured.errorCode = code;
    if (!structured.errorDetail) structured.errorDetail = { code, message: msg };
  }
  return {
    content: [
      {
        type: "text",
        text: text ?? JSON.stringify(structured, null, 2),
      },
    ],
    structuredContent: structured,
    ...(isError ? { isError: true } : {}),
  };
}

export const TOOL_DEFINITIONS = Object.freeze([
  {
    name: "ske_scan",
    description: "Run deterministic repository scan and update .ske/ local intelligence cache.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        full: {
          type: "boolean",
          description: "Force a full rescan instead of incremental git-diff scan.",
        },
      },
    },
  },
  {
    name: "ske_context",
    description: "Retrieve task-specific deterministic project context with provenance within a token budget.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["task"],
      properties: {
        task: {
          type: "string",
          minLength: 1,
          description: "Task query describing the code or area to retrieve context for.",
        },
        budget: {
          type: "integer",
          minimum: 1,
          description: "Maximum estimated token budget (positive integer, default 2000).",
        },
      },
    },
  },
  {
    name: "ske_impact",
    description: "Analyze deterministic reverse-dependency change impact and affected test files.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        files: {
          type: "array",
          items: { type: "string", minLength: 1 },
          description: "Explicit list of repository-relative file paths to analyze.",
        },
        baseCommit: {
          type: "string",
          minLength: 1,
          description: "Git commit SHA/ref to diff against instead of working tree.",
        },
      },
    },
  },
  {
    name: "ske_capabilities",
    description: "Load and validate SKE's deterministic capability registry.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_adopt",
    description: "Run non-destructive brownfield adoption readiness audit (read-only by default; does not write .ske/).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_guard_check",
    description: "Read-only governance check against a task packet JSON (never permits Tier C self-approval).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["packetPath"],
      properties: {
        packetPath: {
          type: "string",
          minLength: 1,
          description: "Repository-relative path to a task packet JSON file.",
        },
        baseCommit: {
          type: "string",
          minLength: 1,
          description: "Optional git commit SHA/ref overriding packet.baseCommit.",
        },
      },
    },
  },
  {
    name: "ske_next",
    description: "Read-only Agent Compass: returns phase, state, activeTask, recentLog, blockers, and recommendedAction.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_check",
    description: "Read-only validation of repository structure, token budget, config schema, and skill packs.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        mode: {
          type: "string",
          enum: ["template", "project"],
          description: "Optional explicit check mode override.",
        },
        strict: {
          type: "boolean",
          description: "Enable strict validation mode.",
        },
      },
    },
  },
  {
    name: "ske_secret_scan",
    description: "Read-only secret scan across repository files (never emits raw secret values).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        files: {
          type: "array",
          items: { type: "string", minLength: 1 },
          description: "Optional explicit list of repository-relative file paths to scan.",
        },
      },
    },
  },
  {
    name: "ske_handoff_status",
    description: "Read-only snapshot of .handoff/ tasks, active task, recent log entries, and STATE.md summary.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_docs_status",
    description: "Read-only status report for core and conditional project documentation.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_review_diff",
    description: "Read-only reproducible JSON review bundle derived from git diff (never writes to disk).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        diffSpec: {
          type: "string",
          description: "Optional git diff ref/range (e.g. main or main...HEAD).",
        },
        failOnSecret: {
          type: "boolean",
          description: "Fail closed if any secret finding is detected in the diff.",
        },
      },
    },
  },
  {
    name: "ske_verify",
    description: "Scoped loop tool: runs secret-scan, scope/risk guard, commands, and customGates; writes only .ske/last-verify.json.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ske_handoff_start",
    description: "Scoped loop tool: starts/activates a task in .handoff/tasks/<ID>.json and auto-regenerates .handoff/STATE.md.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "title"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          description: "Task ID matching ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$.",
        },
        title: {
          type: "string",
          minLength: 1,
          description: "Short task title or goal.",
        },
        allowedPaths: {
          type: "array",
          items: { type: "string", minLength: 1 },
          description: "Optional repository-relative paths allowed for this task.",
        },
      },
    },
  },
  {
    name: "ske_handoff_done",
    description: "Scoped loop tool: marks a task DONE, appends to .handoff/LOG.md, and auto-regenerates .handoff/STATE.md.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id", "summary"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          description: "Existing task ID to close out.",
        },
        summary: {
          type: "string",
          minLength: 1,
          description: "Concise completion summary.",
        },
        allowUnverified: {
          type: "boolean",
          description: "Explicit override for strict tier when last verify has not passed (recorded in LOG.md).",
        },
      },
    },
  },
  {
    name: "ske_handoff_sync",
    description: "Scoped loop tool: atomically regenerates .handoff/STATE.md from .handoff/ and git HEAD.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
]);

const TOOL_HANDLERS = {
  ske_scan(root, args) {
    assertAllowedKeys(args, new Set(["full"]), "ske_scan");
    if (args.full !== undefined && typeof args.full !== "boolean") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_scan': 'full' must be a boolean",
      );
    }
    const result = scanProject(root, { full: args.full === true });
    return toToolResult(result);
  },

  ske_context(root, args) {
    assertAllowedKeys(args, new Set(["task", "budget"]), "ske_context");
    if (!isNonEmptyString(args.task)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_context': 'task' must be a non-empty string",
      );
    }
    if (args.budget !== undefined) {
      if (typeof args.budget !== "number" || !Number.isInteger(args.budget) || args.budget <= 0) {
        throw rpcError(
          JSON_RPC_ERRORS.INVALID_PARAMS,
          "Invalid arguments for 'ske_context': 'budget' must be a positive integer",
        );
      }
    }
    const result = retrieveContext(root, {
      task: args.task,
      ...(args.budget !== undefined ? { budgetTokens: args.budget } : {}),
    });
    if (!result.ok) {
      return toToolResult(result, { isError: true });
    }
    return toToolResult(result, {
      text: `${formatContextMarkdown(result)}\n\n${JSON.stringify(result, null, 2)}`,
    });
  },

  ske_impact(root, args) {
    assertAllowedKeys(args, new Set(["files", "baseCommit"]), "ske_impact");
    if (args.files !== undefined) {
      if (!Array.isArray(args.files) || args.files.some((f) => !isNonEmptyString(f))) {
        throw rpcError(
          JSON_RPC_ERRORS.INVALID_PARAMS,
          "Invalid arguments for 'ske_impact': 'files' must be an array of non-empty strings",
        );
      }
      for (const filePath of args.files) {
        assertInsideRoot(root, filePath, "files", "ske_impact");
      }
    }
    if (args.baseCommit !== undefined) {
      if (!isNonEmptyString(args.baseCommit) || args.baseCommit.trim().startsWith("-")) {
        throw rpcError(
          JSON_RPC_ERRORS.INVALID_PARAMS,
          "Invalid arguments for 'ske_impact': 'baseCommit' must be a non-empty git ref not starting with '-'",
        );
      }
    }
    const result = analyzeImpact(root, {
      ...(args.files !== undefined ? { files: args.files } : {}),
      ...(args.baseCommit !== undefined ? { baseCommit: args.baseCommit } : {}),
      readOnly: true,
    });
    if (!result.ok) {
      return toToolResult(result, { isError: true, text: formatImpactReport(result) });
    }
    return toToolResult(result);
  },

  ske_capabilities(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_capabilities");
    const result = loadRegistry(root);
    return toToolResult(
      {
        ok: result.ok,
        schema: "docs/schemas/capability.schema.json",
        count: result.capabilities.length,
        capabilities: result.capabilities,
        ...(result.errors.length > 0 ? { errors: result.errors } : {}),
      },
      { isError: !result.ok },
    );
  },

  ske_adopt(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_adopt");
    const result = adoptProject(root);
    return toToolResult(result, {
      text: `${formatAdoptReport(result)}\n\n${JSON.stringify(result, null, 2)}`,
    });
  },

  ske_guard_check(root, args) {
    assertAllowedKeys(args, new Set(["packetPath", "baseCommit"]), "ske_guard_check");
    if (!isNonEmptyString(args.packetPath)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_guard_check': 'packetPath' must be a non-empty string",
      );
    }
    assertInsideRoot(root, args.packetPath, "packetPath", "ske_guard_check");
    if (args.baseCommit !== undefined && !isNonEmptyString(args.baseCommit)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_guard_check': 'baseCommit' must be a non-empty string",
      );
    }
    // Always enforce approveTierC: false and allowProtectedBranch: false so agents cannot bypass gates.
    const result = evaluateGuard(root, {
      packetPath: args.packetPath,
      ...(args.baseCommit !== undefined ? { baseCommit: args.baseCommit } : {}),
      approveTierC: false,
      allowProtectedBranch: false,
    });
    return toToolResult(result, { isError: !result.ok });
  },

  ske_next(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_next");
    const result = evaluateNext(root);
    return toToolResult(result, {
      text: `${formatNextReport(result)}\n\n${JSON.stringify(result, null, 2)}`,
    });
  },

  ske_check(root, args) {
    assertAllowedKeys(args, new Set(["mode", "strict"]), "ske_check");
    if (args.mode !== undefined && args.mode !== "template" && args.mode !== "project") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_check': 'mode' must be 'template' or 'project'",
      );
    }
    if (args.strict !== undefined && typeof args.strict !== "boolean") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_check': 'strict' must be a boolean",
      );
    }
    const cliArgs = [join(SKE_PACKAGE_ROOT, "scripts", "ske.mjs"), "check", root, "--json"];
    if (args.mode) cliArgs.push("--mode", args.mode);
    if (args.strict === true) cliArgs.push("--strict");
    const r = spawnSync(process.execPath, cliArgs, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    let parsed;
    try {
      parsed = JSON.parse((r.stdout || "").trim());
    } catch {
      return toToolResult(
        { ok: false, schemaVersion: CLI_JSON_SCHEMA_VERSION, error: (r.stderr || r.stdout || "ske check failed").trim() },
        { isError: true },
      );
    }
    return toToolResult(parsed, { isError: !parsed.ok });
  },

  ske_secret_scan(root, args) {
    assertAllowedKeys(args, new Set(["files"]), "ske_secret_scan");
    let targetFiles = null;
    if (args.files !== undefined) {
      if (!Array.isArray(args.files) || args.files.some((f) => !isNonEmptyString(f))) {
        throw rpcError(
          JSON_RPC_ERRORS.INVALID_PARAMS,
          "Invalid arguments for 'ske_secret_scan': 'files' must be an array of non-empty strings",
        );
      }
      for (const filePath of args.files) {
        assertRelativeSafePath(root, filePath, "files", "ske_secret_scan");
      }
      targetFiles = args.files;
    } else {
      const gitFiles = listGitAwareFiles(root, BASE_SKIP_DIRS);
      targetFiles = gitFiles !== null
        ? gitFiles
        : walkFiles(root, { skipDirs: BASE_SKIP_DIRS }).map((f) => toPosix(relative(root, f)));
    }
    const result = scanFilesForSecrets(root, targetFiles, { classifyGit: true, engine: "node-regex-fallback" });
    return toToolResult({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...result }, { isError: !result.ok });
  },

  ske_handoff_status(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_handoff_status");
    const result = getHandoffStatus(root);
    return toToolResult(result);
  },

  ske_docs_status(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_docs_status");
    const result = inspectProjectDocs(root);
    return toToolResult({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...result });
  },

  ske_review_diff(root, args) {
    assertAllowedKeys(args, new Set(["diffSpec", "failOnSecret"]), "ske_review_diff");
    if (args.diffSpec !== undefined && typeof args.diffSpec !== "string") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_review_diff': 'diffSpec' must be a string",
      );
    }
    if (args.failOnSecret !== undefined && typeof args.failOnSecret !== "boolean") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_review_diff': 'failOnSecret' must be a boolean",
      );
    }
    const result = buildReviewBundle(root, {
      diffSpec: args.diffSpec ?? "",
      failOnSecret: args.failOnSecret === true,
    });
    if (!result.ok) {
      return toToolResult(
        {
          ok: false,
          schemaVersion: CLI_JSON_SCHEMA_VERSION,
          error: result.error,
          ...(result.secretScan ? { secretScan: result.secretScan } : {}),
        },
        { isError: true },
      );
    }
    return toToolResult({
      ok: true,
      schemaVersion: CLI_JSON_SCHEMA_VERSION,
      ...result.bundle,
    });
  },

  ske_verify(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_verify");
    const result = evaluateVerify(root);
    return toToolResult(result, { isError: !result.ok });
  },

  ske_handoff_start(root, args) {
    assertAllowedKeys(args, new Set(["id", "title", "allowedPaths"]), "ske_handoff_start");
    if (!isNonEmptyString(args.id)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_handoff_start': 'id' must be a non-empty string",
      );
    }
    if (!isNonEmptyString(args.title)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_handoff_start': 'title' must be a non-empty string",
      );
    }
    if (args.allowedPaths !== undefined) {
      if (!Array.isArray(args.allowedPaths) || args.allowedPaths.some((p) => !isNonEmptyString(p))) {
        throw rpcError(
          JSON_RPC_ERRORS.INVALID_PARAMS,
          "Invalid arguments for 'ske_handoff_start': 'allowedPaths' must be an array of non-empty strings",
        );
      }
      for (const p of args.allowedPaths) {
        assertRelativeSafePath(root, p, "allowedPaths", "ske_handoff_start");
      }
    }
    const result = startHandoffTask(root, {
      id: args.id,
      title: args.title,
      allowedPaths: args.allowedPaths ?? [],
    });
    return toToolResult(result, { isError: !result.ok });
  },

  ske_handoff_done(root, args) {
    assertAllowedKeys(args, new Set(["id", "summary", "allowUnverified"]), "ske_handoff_done");
    if (!isNonEmptyString(args.id)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_handoff_done': 'id' must be a non-empty string",
      );
    }
    if (!isNonEmptyString(args.summary)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_handoff_done': 'summary' must be a non-empty string",
      );
    }
    if (args.allowUnverified !== undefined && typeof args.allowUnverified !== "boolean") {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_handoff_done': 'allowUnverified' must be a boolean",
      );
    }
    const result = doneHandoffTask(root, {
      id: args.id,
      summary: args.summary,
      allowUnverified: args.allowUnverified === true,
    });
    return toToolResult(result, { isError: !result.ok });
  },

  ske_handoff_sync(root, args) {
    assertAllowedKeys(args, new Set([]), "ske_handoff_sync");
    const result = syncHandoffState(root);
    if (!result.ok) return toToolResult(result, { isError: true });
    const { content: _content, ...summary } = result;
    return toToolResult(summary);
  },
};

export function handleJsonRpcMessage(message, root) {
  if (!isPlainObject(message)) {
    return makeErrorResponse(null, JSON_RPC_ERRORS.INVALID_REQUEST, "Invalid Request: expected JSON object");
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");
  const id = message.id;
  if (message.jsonrpc !== "2.0" || !isNonEmptyString(message.method)) {
    return hasId
      ? makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_REQUEST, "Invalid Request: missing jsonrpc '2.0' or method")
      : makeErrorResponse(null, JSON_RPC_ERRORS.INVALID_REQUEST, "Invalid Request: missing jsonrpc '2.0' or method");
  }
  if (hasId && id !== null && typeof id !== "string" && typeof id !== "number") {
    return makeErrorResponse(null, JSON_RPC_ERRORS.INVALID_REQUEST, "Invalid Request: 'id' must be string, number, or null");
  }

  const { method, params } = message;

  // Notifications carry no id and must not receive a response.
  if (!hasId) {
    return null;
  }

  try {
    if (method === "initialize") {
      if (params !== undefined && !isPlainObject(params)) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, "Invalid params for 'initialize': expected object");
      }
      const requested = typeof params?.protocolVersion === "string" && params.protocolVersion.trim()
        ? params.protocolVersion
        : MCP_PROTOCOL_VERSION;
      return makeResultResponse(id, {
        protocolVersion: requested,
        capabilities: {
          tools: {},
        },
        serverInfo: SERVER_INFO,
      });
    }

    if (method === "ping") {
      return makeResultResponse(id, {});
    }

    if (method === "tools/list") {
      return makeResultResponse(id, { tools: TOOL_DEFINITIONS });
    }

    if (method === "tools/call") {
      if (!isPlainObject(params)) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, "Invalid params for 'tools/call': expected object");
      }
      if (!isNonEmptyString(params.name)) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, "Invalid params for 'tools/call': 'name' must be a non-empty string");
      }
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!isPlainObject(args)) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, "Invalid params for 'tools/call': 'arguments' must be an object");
      }
      const handler = Object.prototype.hasOwnProperty.call(TOOL_HANDLERS, params.name)
        ? TOOL_HANDLERS[params.name]
        : null;
      if (!handler) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, `Unknown tool: ${params.name}`);
      }
      const result = handler(root, args);
      return makeResultResponse(id, result);
    }

    return makeErrorResponse(id, JSON_RPC_ERRORS.METHOD_NOT_FOUND, `Method not found: ${method}`);
  } catch (err) {
    if (err && typeof err.rpcCode === "number") {
      return makeErrorResponse(id, err.rpcCode, err.message, err.rpcData);
    }
    const detail = err instanceof Error ? err.message : String(err);
    return makeErrorResponse(id, JSON_RPC_ERRORS.INTERNAL_ERROR, `Internal error: ${detail}`);
  }
}

export function startMcpServer(
  root = process.cwd(),
  { input = process.stdin, output = process.stdout, stderr = process.stderr } = {},
) {
  const absRoot = resolve(root);
  let buffer = "";
  let closed = false;

  const log = (msg) => {
    try {
      stderr.write(`[ske-mcp] ${msg}\n`);
    } catch {
      // Ignore stderr write errors during shutdown.
    }
  };

  const send = (payload) => {
    if (closed || !payload) return;
    try {
      output.write(`${JSON.stringify(payload)}\n`);
    } catch (err) {
      if (err?.code === "EPIPE") {
        closed = true;
      } else {
        log(`stdout write error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  const processLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      send(makeErrorResponse(
        null,
        JSON_RPC_ERRORS.PARSE_ERROR,
        `Parse error: ${err instanceof Error ? err.message : String(err)}`,
      ));
      return;
    }
    const response = handleJsonRpcMessage(parsed, absRoot);
    if (response !== null) send(response);
  };

  return new Promise((resolveDone) => {
    const finish = () => {
      if (closed) return;
      closed = true;
      if (buffer.trim()) processLine(buffer);
      buffer = "";
      resolveDone();
    };

    input.setEncoding("utf8");
    input.on("data", (chunk) => {
      buffer += chunk;
      let nl = buffer.indexOf("\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        processLine(line);
        nl = buffer.indexOf("\n");
      }
    });
    input.on("end", finish);
    input.on("close", finish);
    input.on("error", (err) => {
      log(`stdin error: ${err instanceof Error ? err.message : String(err)}`);
      finish();
    });
    output.on("error", (err) => {
      if (err?.code === "EPIPE") finish();
    });

    log(`started stdio server (root=${absRoot})`);
  });
}
