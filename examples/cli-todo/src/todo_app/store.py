"""JSON file adapter for the task store (boundary: filesystem)."""

from __future__ import annotations

import json
from pathlib import Path

from todo_app.core import Task, parse_tasks, serialize


def load(path: Path) -> tuple[Task, ...]:
    if not path.exists():
        return ()
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        return ()
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"corrupt task store at {path}: {exc}") from exc
    return parse_tasks(raw)


def save(path: Path, tasks: tuple[Task, ...]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(serialize(tasks), indent=2) + "\n", encoding="utf-8")
