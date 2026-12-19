"""Pure task domain logic. No file I/O, no CLI, no network."""

from __future__ import annotations

from dataclasses import dataclass, replace


class InvalidTaskData(ValueError):
    """Persisted task data failed boundary validation."""


@dataclass(frozen=True)
class Task:
    id: int
    title: str
    done: bool = False


def parse_tasks(raw: object) -> tuple[Task, ...]:
    """Validate persisted JSON shape at the boundary; corrupt data is an error."""
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise InvalidTaskData(f"task store must be a JSON list, got {type(raw).__name__}")
    out: list[Task] = []
    for item in raw:
        if not isinstance(item, dict):
            raise InvalidTaskData("each task must be a JSON object")
        tid = item.get("id")
        title = item.get("title")
        done = item.get("done", False)
        if isinstance(tid, bool) or not isinstance(tid, int):
            raise InvalidTaskData("task id must be an integer")
        if not isinstance(title, str) or not title.strip():
            raise InvalidTaskData("task title must be a non-empty string")
        if not isinstance(done, bool):
            raise InvalidTaskData("task done must be a boolean")
        out.append(Task(id=tid, title=title, done=done))
    return tuple(out)


def serialize(tasks: tuple[Task, ...]) -> list[dict[str, object]]:
    return [{"id": t.id, "title": t.title, "done": t.done} for t in tasks]


def add(tasks: tuple[Task, ...], title: str) -> tuple[tuple[Task, ...], Task]:
    clean = title.strip()
    if not clean:
        raise ValueError("title must not be empty")
    next_id = (max((t.id for t in tasks), default=0)) + 1
    created = Task(id=next_id, title=clean)
    return (*tasks, created), created


def mark_done(tasks: tuple[Task, ...], task_id: int) -> tuple[Task, ...]:
    if isinstance(task_id, bool) or not isinstance(task_id, int):
        raise InvalidTaskData("task id must be an integer")
    updated: list[Task] = []
    found = False
    for t in tasks:
        if t.id == task_id:
            updated.append(replace(t, done=True))
            found = True
        else:
            updated.append(t)
    if not found:
        raise KeyError(task_id)
    return tuple(updated)


def clear_done(tasks: tuple[Task, ...]) -> tuple[Task, ...]:
    return tuple(t for t in tasks if not t.done)
