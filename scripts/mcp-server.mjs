// Zero-dependency MCP server over stdio (Node >=18, ESM).
// Protocol: JSON-RPC 2.0 newline-delimited messages over stdin/stdout.
// All diagnostic logs go to stderr only — stdout is strictly reserved for JSON-RPC messages.

import { resolve } from "node:path";
import { assertSafeFileInRoot, readPackageVersion } from "./fs-safe.mjs";
import { scanProject } from "./intel/store.mjs";
import { formatContextMarkdown, retrieveContext } from "./intel/context.mjs";
import { analyzeImpact, formatImpactReport } from "./intel/impact.mjs";
import { adoptProject, formatAdoptReport } from "./intel/adopt.mjs";
import { loadRegistry } from "./registry.mjs";
import { evaluateGuard } from "./governance.mjs";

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
  return {
    content: [
      {
        type: "text",
        text: text ?? JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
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
      properties: {
        domainProfile: {
          type: "string",
          minLength: 1,
          description: "Optional domain profile override (e.g. 'robotics').",
        },
      },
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
        domainProfile: {
          type: "string",
          minLength: 1,
          description: "Optional domain profile override (e.g. 'robotics').",
        },
      },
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
    assertAllowedKeys(args, new Set(["domainProfile"]), "ske_adopt");
    if (args.domainProfile !== undefined && !isNonEmptyString(args.domainProfile)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_adopt': 'domainProfile' must be a non-empty string",
      );
    }
    const result = adoptProject(root, {
      ...(args.domainProfile !== undefined ? { domainProfile: args.domainProfile } : {}),
    });
    return toToolResult(result, {
      text: `${formatAdoptReport(result)}\n\n${JSON.stringify(result, null, 2)}`,
    });
  },

  ske_guard_check(root, args) {
    assertAllowedKeys(args, new Set(["packetPath", "baseCommit", "domainProfile"]), "ske_guard_check");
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
    if (args.domainProfile !== undefined && !isNonEmptyString(args.domainProfile)) {
      throw rpcError(
        JSON_RPC_ERRORS.INVALID_PARAMS,
        "Invalid arguments for 'ske_guard_check': 'domainProfile' must be a non-empty string",
      );
    }
    // Always enforce approveTierC: false and allowProtectedBranch: false so agents cannot bypass gates.
    const result = evaluateGuard(root, {
      packetPath: args.packetPath,
      ...(args.baseCommit !== undefined ? { baseCommit: args.baseCommit } : {}),
      ...(args.domainProfile !== undefined ? { domainProfile: args.domainProfile } : {}),
      approveTierC: false,
      allowProtectedBranch: false,
    });
    return toToolResult(result, { isError: !result.ok });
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
