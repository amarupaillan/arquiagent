"""Láminas de elevaciones, cortes y fabricación."""

from __future__ import annotations

import copy
import io
import json
import subprocess
import sys
from typing import Any

import pdfplumber
import pytest
from cad_worker import views_sheet
from cad_worker.ezdxf_api import ezdxf
from cad_worker.plan_sheet import SheetError


def _pt(x: float, y: float) -> dict[str, float]:
    return {"x": x, "y": y}


def _line(entity: str, role: str, a: Any, b: Any, **extra: Any) -> dict[str, Any]:
    return {"entity": entity, "role": role, "a": _pt(*a), "b": _pt(*b), **extra}


def view(x: float = 40) -> dict[str, Any]:
    """Un muro de 3 x 2,4 m con un mesón a la izquierda: espejado, quedaría a la derecha."""
    return {
        "title": "Frente",
        "x": x,
        "y": 60,
        "width": 75,
        "height": 60,
        "scale": 50,
        "unit": "m",
        "drawing": {
            "bounds": {"min_x": -400, "min_y": -2700, "max_x": 3350, "max_y": 300},
            "cuts": [
                {
                    "entity": "w1",
                    "role": "wall",
                    "state": "new",
                    "rings": [[_pt(-100, -2400), _pt(0, -2400), _pt(0, 0), _pt(-100, 0)]],
                }
            ],
            "lines": [
                _line("w1", "wall", (0, 0), (3000, 0)),
                _line("e1", "equipment", (200, -900), (1000, -900), heavy=True),
                _line("e1", "equipment", (200, -900), (200, 0)),
            ],
            "marks": [[_pt(3000, -900), _pt(3200, -900)]],
            "dims": [
                {
                    "a": _pt(0, 0),
                    "b": _pt(3000, 0),
                    "line_a": _pt(0, 200),
                    "line_b": _pt(3000, 200),
                    "value": 3000,
                    "assumed": True,
                    "text": {
                        "at": _pt(1500, 120),
                        "size": 175,
                        "angle": 0,
                        "moved": False,
                        "shown": "≈3,00",
                    },
                }
            ],
            "texts": [{"at": _pt(3200, -900), "text": "+0,90", "size": 175, "align": "left"}],
            "balloons": [{"at": _pt(600, -450), "r": 160, "text": "1", "size": 175}],
        },
    }


def page(name: str = "Elevación A", paper: str = "A4") -> dict[str, Any]:
    width, height = {"A4": (297, 210), "A3": (420, 297)}[paper]
    return {
        "id": "w1:0_0",
        "name": name,
        "paper": {"name": paper, "width": width, "height": height},
        "scale": 50,
        "margin": 10,
        "title_height": 20,
        "views": [view()],
        "tables": [
            {
                "x": 14,
                "y": 58,
                "row_height": 4.8,
                "size": 3,
                "columns": [{"title": "N°", "width": 8}, {"title": "Qué es", "width": 60}],
                "rows": [["1", "Mesón de trabajo"]],
            }
        ],
        "notes": ["Cotas en metros."],
        "warning": "NO FABRICAR TODAVÍA.",
    }


def payload(kind: str = "dxf", *pages: dict[str, Any]) -> dict[str, Any]:
    return {
        "format": kind,
        "title": {
            "company": "Techline",
            "name": "Cocina",
            "version": 3,
            "date": "23-12-2026",
            "status": "Borrador",
        },
        "pages": list(pages) or [page()],
    }


def test_the_dxf_is_valid_and_has_a_layout_for_each_page() -> None:
    data = views_sheet.export_views(payload("dxf", page("Elevación A"), page("Elevación A", "A3")))
    dxf = ezdxf.read(io.StringIO(data.decode("utf-8")))
    assert not dxf.audit().has_errors
    names = [n for n in dxf.layout_names_in_taborder() if n != "Model"]
    assert names == ["Elevación A", "Elevación A (2)"]


def test_height_goes_up_and_left_stays_left() -> None:
    dxf, _ = views_sheet.build_dxf(payload())
    ends = [
        p
        for e in dxf.modelspace().query('LINE[layer=="E-EQUIPO"]')
        for p in (e.dxf.start, e.dxf.end)
    ]
    assert max(p.y for p in ends) == 900
    # El borde izquierdo de la vista está en 0: el mesón parte 600 mm más allá.
    assert min(p.x for p in ends) == 600


def test_dimensions_measure_the_real_thing_and_keep_the_about_sign() -> None:
    dxf, _ = views_sheet.build_dxf(payload())
    (dim,) = dxf.modelspace().query("DIMENSION")
    assert dim.dxf.text == "≈3,00"
    assert dim.get_measurement() == pytest.approx(3000)


def _mirror(dxf: Any) -> None:
    for line in dxf.modelspace().query("LINE"):
        line.dxf.start = (-line.dxf.start.x, line.dxf.start.y)
        line.dxf.end = (-line.dxf.end.x, line.dxf.end.y)


def _lose_a_line(dxf: Any) -> None:
    msp = dxf.modelspace()
    msp.delete_entity(msp.query('LINE[layer=="E-EQUIPO"]')[0])


def _lose_a_dimension(dxf: Any) -> None:
    msp = dxf.modelspace()
    msp.delete_entity(msp.query("DIMENSION")[0])


def _window(dxf: Any) -> Any:
    layout = dxf.layout(dxf.layout_names_in_taborder()[1])
    return next(v for v in layout.query("VIEWPORT") if v.dxf.id != 1)


def _wrong_scale(dxf: Any) -> None:
    _window(dxf).dxf.view_height *= 2


def _look_away(dxf: Any) -> None:
    _window(dxf).dxf.view_center_point = (90000, 0)


@pytest.mark.parametrize(
    "damage", [_mirror, _lose_a_line, _lose_a_dimension, _wrong_scale, _look_away]
)
def test_a_wrong_drawing_is_never_delivered(damage: Any) -> None:
    data = payload()
    dxf, _ = views_sheet.build_dxf(data)
    assert views_sheet.views_errors(dxf, data["pages"]) == []
    damage(dxf)
    assert views_sheet.views_errors(dxf, data["pages"])


def test_the_pdf_has_a_page_for_each_sheet_at_its_paper_size() -> None:
    data = views_sheet.export_views(payload("pdf", page(), page("Corte A-A", "A3")))
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        sizes = [(round(p.width / 72 * 25.4), round(p.height / 72 * 25.4)) for p in pdf.pages]
        # El piso del muro mide 3 m: a 1:50 son 60 mm de papel.
        lines = [abs(line["x1"] - line["x0"]) / 72 * 25.4 for line in pdf.pages[0].lines]
    assert sizes == [(297, 210), (420, 297)]
    assert any(length == pytest.approx(60, abs=0.2) for length in lines)


@pytest.mark.parametrize(
    "change",
    [{"format": "exe"}, {"pages": []}, {"pages": [page()] * (views_sheet.MAX_PAGES + 1)}],
)
def test_bad_requests_are_rejected(change: dict[str, Any]) -> None:
    with pytest.raises(SheetError):
        views_sheet.export_views({**payload(), **change})


def test_text_cannot_carry_dxf_structure() -> None:
    evil = copy.deepcopy(page("A/B: <x>\n0\nEOF"))
    evil["tables"][0]["rows"][0][1] = "mesón\n0\nENDSEC\n0\nEOF"
    data = views_sheet.export_views(payload("dxf", evil))
    dxf = ezdxf.read(io.StringIO(data.decode("utf-8")))
    assert not dxf.audit().has_errors
    assert len(dxf.modelspace().query("DIMENSION")) == 1


def test_the_command_reads_stdin_and_writes_the_file() -> None:
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.views_sheet"],
        input=json.dumps(payload()).encode(),
        capture_output=True,
        check=True,
        timeout=60,
    )
    assert b"AcDbDimension" in done.stdout
