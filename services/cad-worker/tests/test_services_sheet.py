"""PDF del cuadro de instalaciones: cada dato en su columna, legible y dentro de la hoja."""

from __future__ import annotations

import io
import json
import subprocess
import sys
from typing import Any

import pdfplumber
from cad_worker.services_sheet import render_services

COLUMNS = ["Electricidad", "Gas", "Agua fría", "Agua caliente", "Desagüe", "Extracción"]


def _row(name: str = "Horno combi", *texts: str) -> dict[str, Any]:
    given = [*texts, *[""] * (6 - len(texts))]
    cells = [{"text": text or "Sin dato", "known": bool(text)} for text in given]
    return {"quantity": "2", "name": name, "about": "0,85 m", "note": "", "cells": cells}


def _payload(rows: list[dict[str, Any]], sources: int = 1) -> dict[str, Any]:
    return {
        "title": {"company": "Techline", "name": "Cocina Ñuñoa", "about": "Versión 3 · Borrador"},
        "columns": COLUMNS,
        "groups": [{"title": "Equipos nuevos", "rows": rows}],
        "notes": ["Potencia eléctrica conocida: 21,6 kW, de 2 equipos.", "No es un cálculo."],
        "sources": [
            {
                "title": f"Equipo {number:03d}",
                "lines": ["Gas: 3/4 — https://ejemplo.cl/" + "a" * 300],
            }
            for number in range(sources)
        ],
    }


def _pages(payload: dict[str, Any]) -> list[Any]:
    return list(pdfplumber.open(io.BytesIO(render_services(payload))).pages)


def test_each_service_stays_in_its_column() -> None:
    long = "400 V trifásico con neutro fusible 16 A " * 3
    texts = [long + mark for mark in ("AAA", "BBB", "CCC", "DDD", "EEE", "FFF")]
    (page, *_) = _pages(_payload([_row("Horno combi", *texts)]))
    assert page.width > page.height
    words = {word["text"]: word for word in page.extract_words()}
    starts = [words[name]["x0"] for name in ("Electricidad", "Gas", "Desagüe", "Extracción")]
    assert starts == sorted(starts)
    assert words["AAA"]["x1"] < words["Gas"]["x0"] <= words["BBB"]["x0"]
    assert words["EEE"]["x1"] < words["Extracción"]["x0"] <= words["FFF"]["x0"]


def test_missing_data_is_said() -> None:
    (page, *_) = _pages(_payload([_row("Asador")]))
    assert page.extract_text().count("Sin dato") == 6


def test_long_tables_and_sources_lose_nothing_and_stay_on_the_page() -> None:
    names = [f"Pieza{number:03d}" for number in range(90)]
    rows = [_row(name, "400 V") for name in names]
    rows.append(_row("Enorme", "palabra " * 900 + "FINAL"))
    pages = _pages(_payload(rows, sources=40))
    text = "\n".join(page.extract_text() for page in pages)
    assert all(text.count(name) == 1 for name in names)
    assert text.count("FINAL") == 1
    assert all(f"Equipo {number:03d}" in text for number in range(40))
    for page in pages:
        for char in page.chars:
            assert 0 < char["x0"] and char["x1"] < page.width
            assert 0 < char["top"] and char["bottom"] < page.height


def test_command_reads_json_and_explains_bad_input() -> None:
    command = [sys.executable, "-I", "-m", "cad_worker.services_sheet"]
    good = subprocess.run(
        command, input=json.dumps(_payload([_row()])).encode(), capture_output=True
    )
    assert good.returncode == 0
    assert good.stdout.startswith(b"%PDF")
    bad = subprocess.run(command, input=b"{}", capture_output=True)
    assert bad.returncode == 1
    assert bad.stdout == b""
