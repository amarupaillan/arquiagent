"""PDF de la cotización: todo lo que manda la app tiene que quedar legible y dentro de la hoja."""

from __future__ import annotations

import io
import json
import subprocess
import sys
from typing import Any

import pdfplumber
from cad_worker.quote_sheet import render_quote


def _row(name: str = "Mesón", **more: str) -> dict[str, str]:
    row = {"quantity": "2", "name": name, "about": "1,50 × 0,70 m", "unit": "$100", "total": "$200"}
    return {**row, **more}


def _payload(rows: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "title": {"company": "Techline", "name": "Cocina Ñuñoa", "about": "Versión 3 · Borrador"},
        "groups": [{"title": "Componentes a fabricar", "subtotal": "$200", "rows": rows}],
        "totals": [["Neto", "$200"], ["IVA 19%", "$38"], ["Total parcial", "$238"]],
        "notes": ["Falta 1 precio: el total no los incluye."],
    }


def _pages(payload: dict[str, Any]) -> list[Any]:
    pdf = pdfplumber.open(io.BytesIO(render_quote(payload)))
    return list(pdf.pages)


def test_shows_every_amount_and_the_partial_total() -> None:
    (page,) = _pages(_payload([_row(), _row("Campana", unit="Sin precio", total="")]))
    text = page.extract_text()
    for expected in ("Cocina Ñuñoa", "Mesón", "$200", "Sin precio", "Total parcial", "$238"):
        assert expected in text
    assert "Falta 1 precio" in text


def test_dollar_signs_in_a_name_are_not_a_formula() -> None:
    (page,) = _pages(_payload([_row(r"Mesón $x^2$ \frac")]))
    assert r"$x^2$ \frac" in page.extract_text()


def test_long_lists_continue_on_new_pages_without_losing_rows() -> None:
    names = [f"Pieza {number:03d}" for number in range(120)]
    pages = _pages(_payload([_row(name) for name in names]))
    assert len(pages) > 2
    text = "\n".join(page.extract_text() for page in pages)
    assert all(text.count(name) == 1 for name in names)
    assert f"{len(pages)} de {len(pages)}" in text


def test_long_names_wrap_inside_their_column() -> None:
    pages = _pages(_payload([_row("Refrigerador industrial " * 12), _row("X" * 120)]))
    for page in pages:
        assert all(0 < char["x0"] and char["x1"] < page.width for char in page.chars)
        amounts = [word for word in page.extract_words() if word["text"] == "$100"]
        names = [char for char in page.chars if char["text"] == "X"]
        assert max(char["x1"] for char in names) < min(word["x0"] for word in amounts)


def test_command_reads_json_and_explains_bad_input() -> None:
    command = [sys.executable, "-I", "-m", "cad_worker.quote_sheet"]
    good = subprocess.run(
        command, input=json.dumps(_payload([_row()])).encode(), capture_output=True
    )
    assert good.returncode == 0
    assert good.stdout.startswith(b"%PDF")
    bad = subprocess.run(command, input=b"{}", capture_output=True)
    assert bad.returncode == 1
    assert bad.stdout == b""
