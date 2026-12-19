"""Thin CLI over core domain + store. Exit codes: 0 ok, 1 user error, 2 usage error."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from todo_app import core, store


def default_path() -> Path:
    env = os.environ.get("TODO_FILE")
    return Path(env) if env else Path.cwd() / "todo.json"


def format_task(task: core.Task) -> str:
    box = "[x]" if task.done else "[ ]"
    return f"{box} {task.id}: {task.title}"


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="todo", description="Offline CLI task tracker")
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser("add", help="add a task")
    a.add_argument("title", nargs="+")
    sub.add_parser("list", help="list tasks")
    d = sub.add_parser("done", help="mark a task done")
    d.add_argument("id", type=int)
    sub.add_parser("clear", help="remove completed tasks")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    path = default_path()
    try:
        tasks = store.load(path)
        if args.command == "add":
            tasks, created = core.add(tasks, " ".join(args.title))
            store.save(path, tasks)
            print(format_task(created))
        elif args.command == "list":
            if not tasks:
                print("(no tasks)")
            for t in tasks:
                print(format_task(t))
        elif args.command == "done":
            store.save(path, core.mark_done(tasks, args.id))
            print(f"done {args.id}")
        elif args.command == "clear":
            kept = core.clear_done(tasks)
            store.save(path, kept)
            print(f"cleared {len(tasks) - len(kept)} task(s)")
    except KeyError:
        print(f"error: no task with id {args.id}", file=sys.stderr)
        return 1
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
