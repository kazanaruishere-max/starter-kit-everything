# STEERED-SNAPSHOT — cli-todo (preset: cli-library)

Snapshot of what `/steer` wrote for this example project. In a real project these values live in the repo root; here they are kept inside the example so the template itself stays unsteered.

## State (`docs/project/agent-state.md` in a steered project)
```yaml
steered: true
preset: "cli-library"
canonical_language: "en"
operator_language: "auto"
project: "todo-app"
```

## VERIFY.md (filled by steer)
```powershell
uv run ruff check .
uv run pyright
uv run pytest -q
git diff --check
```
Expected: ruff 0 errors, pyright 0 errors, pytest 100% passing, git diff --check exit 0.

## Invariants added by steer
- Task titles must be non-empty after stripping whitespace.
- Task ids are positive integers assigned sequentially; boolean ids rejected.
- Store file must be a JSON list of `{id, title, done}` objects; corrupt shape → user error, never silent reset.
- No network access in unit tests; CLI exits 0 (ok), 1 (user error), 2 (usage error via argparse).
- Deterministic tests: fixed fixtures, `tmp_path` isolation.

## Stack ADR (`docs/adr/ADR-002-stack-cli-library.md` in a steered project)
Python 3.12+ via `uv`; pytest + ruff + pyright. Rejected: Go (slower iteration for a docs example), Node (better E2E elsewhere; Python keeps the example stdlib-only and dependency-light).

## Requirements (in `docs/project/requirements.md` in a steered project)
- `REQ-CLI-001`: `add`/`list`/`done`/`clear` work offline against a JSON file.
- `REQ-CLI-002`: corrupt or wrong-shape store yields a clear user error and nonzero exit.
- `REQ-CLI-003`: domain logic is unit-tested without filesystem, network, or CLI.
