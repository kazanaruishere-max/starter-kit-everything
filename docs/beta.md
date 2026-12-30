# Beta Test Kit (A1) — Test SKE Like a New User

> **Historical note:** This A1 beta test kit was authored for `v0.1.0-beta.1`. Current template version is `v0.4.0`; see [`README.md`](../README.md) and [`docs/FEATURE_MATRIX.md`](FEATURE_MATRIX.md) for current status.

SKE is in **beta pre-release (`v0.1.0-beta.1`)**: template, validator, and cross-OS CI are green, and the core loop is ready for broader real-project testing (see "Known Limitations" in `docs/releases/v0.1.0-beta.1.md`). This kit turns community testing into that proof.

## The test (30–60 minutes)

**Goal:** from a fresh context, act exactly like a new user and build one small real project with SKE — then report every friction point. Do **not** fix SKE during the run; friction notes are the deliverable.

### Safety (beta scope)

- **New/experimental projects only** — do not beta-test SKE on a running production repo (adopt mode for existing repos is backlog, v1.1.0).
- **Sandbox, no real credentials.** Run in a throwaway copy with dummy/empty env vars. Never paste a real key into the sandbox, steer logs, or your report.
- **Deny rules are enforced only where verified** (OpenCode `opencode.json`, Claude Code `.claude/settings.json`). On other harnesses they are advisory — stay alert for destructive commands.
- **Humans merge.** Agents never merge, tag, or release; review every diff before accepting it.

### Rules

1. **Fresh context.** Start a brand-new agent session. Do not import prior SKE knowledge; enter only through `README.md` and `AGENTS.md` like a user would.
2. **You pick the harness.** OpenCode, Claude Code, Codex CLI, Antigravity, omp, or generic — note its version. (`Claude Code` is especially valuable: it proves harness-neutrality.)
3. **Build a real, new project** (not `examples/cli-todo`). Suggested minimal projects — pick your own tiny idea instead if you prefer:
   - CLI expense tracker storing JSON (`exp-tracker`)
   - Markdown link checker for a docs folder
   - Tiny static page generator from a folder of `.md` files
4. **Walk the loop in order:** `/steer` → `/mvp` → `/task` → build (one packet) → `/verify`. Do not run `/promote` yet (A1 gate; production discovery is P2/v1.1.0).
5. **No SKE edits during the run.** If something is wrong or unclear, write it down; fix nothing until the run ends.
6. **Record evidence.** Keep verbatim output tails (`ske check`, build/test commands). No secrets, no absolute private paths in reports.

### Sandbox first

Clone/copy the template into a throwaway directory so the run cannot pollute your real work:

```powershell
# PowerShell (Windows)
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ske-beta-sandbox
# or: "Use this template" on GitHub, then open the copy in your agent CLI
```

```bash
# bash (macOS/Linux)
git clone https://github.com/kazanaruishere-max/starter-kit-everything.git ske-beta-sandbox
```

If you copy without `.git`, initialize one (`git init` + an initial commit) — task packets need a real `baseCommit`.

**Claude Code first run:** accept the workspace **trust dialog** interactively once. Until then Claude Code ignores `.claude/settings.json` permission allows (observed in A1-F2). If the sandbox was copied without `.git`, `git init` first (A1-F3). Report if either trips you up.

## Reporting back (issue template: "Beta test report (A1)")

Open an issue with the **Beta test report (A1)** template and include:

- harness + version, OS/shell, outcome (`PASS` / `PARTIAL` / `BLOCKED` + furthest stage);
- **friction log** — every stuck/confused/guessed step (this is the most valuable part);
- stage evidence (verbatim tails, redacted);
- with-SKE vs without-SKE comparison (time, clarity, mistakes avoided/caused);
- which README claims were **proven** / **not proven**;
- token usage if your harness reports it (optional).

You may also attach your completed end-to-end run as a PR against the sandbox (steer log + packets + evidence) for maintainers to reproduce — please don't PR edits to SKE itself from a test run; file them as friction notes instead.

## Sample run prompt (copy into your harness)

> You are starting fresh in this repository. Read only `README.md` and `AGENTS.md` first, then follow them. Build a small REAL project: [your idea]. Work strictly in order: steer -> mvp -> task -> build -> verify. Do not run promote. Do not edit the SKE kit itself during the run; steer logs and project state are fine. Answer intake in one batch, then proceed stage by stage, reporting raw command output at each step.

## How maintainers use reports

- Triage: each report becomes an A1 friction entry; fixes land only *after* runs, prioritized by (blocker → confusion → polish).
- Gate: **3 independent PASS/PARTIAL runs across ≥2 harnesses** (including at least one non-OpenCode) inform promotion beyond `v0.1.0-beta.1` toward `v1.0.0`. Until then SKE stays pre-release — no final `v1.0.0` tag.
- Existing-repo users: "adopt mode" is tracked as backlog (v1.1.0); if you tried SKE on an existing repo, say so in the report — that scenario is unproven today.

## First-run friction we already know (calibration)

From the maintainer's own blocked A1 attempt (so you can spot more of the same):

- **Credit/billing**: `claude --print` can fail with `Credit balance is too low` before writing anything.
- **Untrusted workspace**: Claude Code ignores `.claude/settings.json` permission allows until the trust dialog is accepted once interactively — not documented in the quickstart yet.
- **No-git copies**: task packets need a real `baseCommit`; a bare file copy must be `git init`-ed first.

See `.handoff/research/A1-friction-log.md` for the living log.
