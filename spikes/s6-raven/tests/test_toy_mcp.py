"""Pruebas unitarias del MCP de juguete: ping, note.create y rechazo de traversal."""

from __future__ import annotations

from pathlib import Path

import pytest
from toy_mcp import server
from toy_mcp.notes import NoteError, create_note, validate_name


def test_ping_echoes_message_and_utc_time() -> None:
    out = server.ping("hola")
    assert out.startswith("pong: hola (")
    assert out.endswith("+00:00)")


def test_note_create_writes_only_inside_base(tmp_path: Path) -> None:
    path = create_note("nota-uno", "contenido", base=tmp_path)
    assert path == (tmp_path / "nota-uno.md").resolve()
    assert path.read_text(encoding="utf-8") == "contenido"
    assert sorted(p.name for p in tmp_path.iterdir()) == ["nota-uno.md"]


@pytest.mark.parametrize(
    "bad",
    [
        "../escape",
        "..",
        "a/b",
        "/etc/passwd",
        "a\\b",
        "nul\x00byte",
        "con espacio",
        "Mayuscula",
        "",
        "a" * 65,
        ".oculto",
        "../../../tmp/x",
    ],
)
def test_traversal_and_invalid_names_are_rejected(tmp_path: Path, bad: str) -> None:
    with pytest.raises(NoteError):
        validate_name(bad)
    with pytest.raises(NoteError):
        create_note(bad, "x", base=tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_existing_file_and_symlink_escape_are_refused(tmp_path: Path) -> None:
    base = tmp_path / "notes"
    outside = tmp_path / "outside.txt"
    outside.write_text("intacto", encoding="utf-8")
    base.mkdir()
    (base / "enlace.md").symlink_to(outside)
    with pytest.raises(NoteError):
        create_note("enlace", "pisar", base=base)
    assert outside.read_text(encoding="utf-8") == "intacto"
    create_note("libre", "a", base=base)
    with pytest.raises(NoteError):
        create_note("libre", "b", base=base)


def test_text_limit_is_enforced(tmp_path: Path) -> None:
    with pytest.raises(NoteError):
        create_note("grande", "x" * 10_001, base=tmp_path)


def test_note_create_tool_returns_error_text_instead_of_raising(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ARQUIAGENT_NOTES_DIR", str(tmp_path))
    assert server.note_create("ok-1", "hola") == "creada: ok-1.md"
    assert server.note_create("../x", "hola").startswith("error: nombre inválido")
