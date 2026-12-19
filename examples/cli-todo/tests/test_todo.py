"""Tests: domain (pure), store boundary, CLI contract."""

import json

import pytest

from todo_app import core
from todo_app.cli import main
from todo_app.store import load, save


# --- domain ---
def test_add_assigns_sequential_ids_and_strips_title():
    tasks, first = core.add((), "  first  ")
    tasks, second = core.add(tasks, "second")
    assert (first.id, first.title) == (1, "first")
    assert second.id == 2
    assert [t.title for t in tasks] == ["first", "second"]


def test_add_empty_title_rejected():
    with pytest.raises(ValueError, match="empty"):
        core.add((), "   ")


def test_mark_done_and_missing_id():
    tasks, _ = core.add((), "x")
    done = core.mark_done(tasks, 1)
    assert done[0].done is True
    with pytest.raises(KeyError):
        core.mark_done(tasks, 99)


def test_clear_done_keeps_open():
    tasks, _ = core.add((), "open")
    tasks, _ = core.add(tasks, "closed")
    tasks = core.mark_done(tasks, 2)
    assert [t.id for t in core.clear_done(tasks)] == [1]


def test_parse_corrupt_shapes():
    with pytest.raises(ValueError):
        core.parse_tasks({"not": "a list"})
    with pytest.raises(ValueError):
        core.parse_tasks([{"id": True, "title": "bool id"}])
    with pytest.raises(ValueError):
        core.parse_tasks([{"id": 1, "title": ""}])


# --- store ---
def test_store_roundtrip_and_missing_file(tmp_path):
    p = tmp_path / "todo.json"
    assert load(p) == ()
    tasks, _ = core.add((), "persist me")
    save(p, tasks)
    assert load(p) == tasks
    assert json.loads(p.read_text(encoding="utf-8"))[0]["title"] == "persist me"


def test_store_corrupt_json_is_value_error(tmp_path):
    p = tmp_path / "todo.json"
    p.write_text("{not json", encoding="utf-8")
    with pytest.raises(ValueError, match="corrupt"):
        load(p)


# --- CLI contract ---
def test_cli_add_list_done_exit_codes(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("TODO_FILE", str(tmp_path / "todo.json"))
    assert main(["add", "hello", "world"]) == 0
    assert "1: hello world" in capsys.readouterr().out
    assert main(["list"]) == 0
    assert "1: hello world" in capsys.readouterr().out
    assert main(["done", "1"]) == 0
    assert main(["done", "99"]) == 1


def test_cli_empty_store_lists_empty(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("TODO_FILE", str(tmp_path / "todo.json"))
    assert main(["list"]) == 0
    assert capsys.readouterr().out.strip() == "(no tasks)"
