# Example: cli-todo (steered project)

A minimal, runnable SKE-steered project: offline CLI task tracker in Python
(preset `cli-library`, stack ADR = `docs/adr/ADR-002-stack-cli-library.md`).

## Run it

```powershell
uv run python -m todo_app add "Ship SKE v1"
uv run python -m todo_app list
uv run python -m todo_app done 1
```

Stdlib only. Data defaults to `todo.json` in the current directory; override with `TODO_FILE`.

## Test it

```powershell
uv run pytest -q
```

## What to look at

| File | Role |
| :--- | :--- |
| `src/todo_app/core.py` | Pure domain logic (add/list/done/clear) — testable without CLI/filesystem |
| `src/todo_app/store.py` | JSON file adapter with boundary validation |
| `src/todo_app/cli.py` | Thin CLI: parse args, call domain, print, map exit codes |
| `tests/test_todo.py` | Domain + persistence + CLI contract tests |
| `STEERED-SNAPSHOT.md` | What `/steer` wrote for this project (VERIFY/invariants/state) |
