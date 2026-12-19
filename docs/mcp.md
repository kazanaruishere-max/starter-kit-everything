# MCP Support

STE ships **no MCP server by default**. This document describes how to connect an optional, pinned, disabled-by-default MCP server (Context7) without weakening the zero-dependency core: nothing is installed, nothing starts, and no secret is bundled.

## 1. What is (and is not) shipped

- **Shipped:** this document + `mcp.example.json` (an inert template; `ste check` validates it) + the one provenance line in `ste.config.json` (`mcp.pinned`).
- **Not shipped:** any runnable MCP config in harness locations (`.mcp.json`, `opencode.json` `mcp`, `.claude/settings.json`), any API key, any `npx -y` unpinned install. Harness configs stay exactly as they are until the operator opts in.

## 2. Pinned server (verified 2026-12-19)

- Package: `@upstash/context7-mcp`
- Pinned version: `4.9.15` (npm `dist-tags.latest` on 2026-12-19; `npm view @upstash/context7-mcp version`)
- Repo: `upstash/context7` — https://github.com/upstash/context7/blob/master/packages/mcp/README.md (accessed 2026-12-19)
  > "You can use the `CONTEXT7_API_KEY` environment variable instead of passing the `--api-key` flag."
- Runtime requirement (upstream README): Node.js >= v20.18.1; API key optional (higher rate limits / private repos).
- License: MIT.

STE **does not bundle a key**. The template references the env var name only (`CONTEXT7_API_KEY`). Never commit a real key; never put one in shared config.

## 3. Enable it yourself (opt-in)

Pick **one** of these and set `CONTEXT7_API_KEY` in your shell / secret manager. STE never edits your harness config for you.

> **Verification status:** the per-harness shapes below are adapted from the Context7 upstream README (accessed 2026-12-19), not re-verified against each harness's official MCP docs in this pass. Treat them as examples; open your harness's official MCP documentation before editing its config, and record URL + date if you add an adapter.

### 3a. Universal stdio snippet (most clients)

Adapt paths to your client; this is the shape documented upstream:

```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp@4.9.15"],
      "env": { "CONTEXT7_API_KEY": "" }
    }
  }
}
```

Full string with API key (upstream; key via `--api-key` flag):

```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp", "--api-key", "YOUR_API_KEY"]
    }
  }
}
```

> Prefer the exact pin `@upstash/context7-mcp@4.9.15` over the floating form above. Do not paste a real key into a committed file.

### 3b. Claude Code (project scope)

```bash
claude mcp add context7 -- npx -y @upstash/context7-mcp@4.9.15
```

`--scope project` writes a project `.mcp.json`; remove it for a user-scope install. (Upstream: `claude mcp add [--scope user] context7 -- npx -y @upstash/context7-mcp --api-key YOUR_API_KEY`.)

### 3c. OpenCode

The Context7 upstream README documents OpenCode 1.x reading servers directly from `mcp` (with `"enabled": true`) and OpenCode 2.x keeping them in `mcp.servers`; run `opencode --version` and check `https://opencode.ai/docs/mcp-servers` before editing. Example for 1.x (never commit a real key):

```json
{
  "mcp": {
    "context7": {
      "type": "local",
      "command": ["npx", "-y", "@upstash/context7-mcp@4.9.15"],
      "enabled": false
    }
  }
}
```

Flip `"enabled"` to `true` only after setting `CONTEXT7_API_KEY` out-of-band.

### 3d. Codex CLI (project `.codex/config.toml`, from upstream)

```toml
[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp@4.9.15"]
startup_timeout_sec = 40
```

### 3e. Antigravity

Context7's upstream setup writes Antigravity's MCP config to the global `~/.gemini/config/mcp_config.json`. Confirm the current location in Antigravity's official MCP docs (`https://antigravity.google/docs/mcp`). Against the local stdio shape:

```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp@4.9.15"]
    }
  }
}
```

## 4. Security audit rules (before enabling any MCP server)

1. **Pin everything.** Exact versions only (`@upstash/context7-mcp@4.9.15`), no `@latest`, no bare `-y pkg`. Verify with `npm view <pkg> version` on the day you enable it.
2. **Read the installer.** `npx -y` executes remote code. Read `package.json` scripts and the server entrypoint before first run; keep the server's network/filesystem reach scoped to what the task needs.
3. **No secrets in repo.** Keys live in env vars / secret managers. Search the diff for your key before committing (`node scripts/ste.mjs secret-scan .`).
4. **Least privilege.** Enable per project, not globally, unless you need it everywhere. Keep tools allowlists narrow (upstream recommends `query-docs` + `resolve-library-id`).
5. **Lifecycle.** Re-pin deliberately when you want a newer version; remove the config when the project no longer needs it. `ste check` only validates the inert template; it never starts a server.

## 5. What `ste check` enforces

`node scripts/ste.mjs check` validates `mcp.example.json`:

- valid JSON;
- exactly one server (`context7`);
- server `disabled: true` (the template must never auto-enable a server);
- `command: "npx"` and args contain the pinned spec `@upstash/context7-mcp@4.9.15` (no floating `@latest`, no bare package);
- no non-empty `CONTEXT7_API_KEY` value anywhere in the file (env var **name** only);
- `ste.config.json` provenance `mcp.pinned` matches `@upstash/context7-mcp@4.9.15`.

Any deviation fails the check — the template cannot silently drift into an enabled or unpinned MCP setup.
