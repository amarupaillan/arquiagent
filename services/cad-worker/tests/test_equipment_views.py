"""Las vistas de un dibujo plano. Todo es inventado, sin archivos de un fabricante."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import ezdwg
import pytest
from cad_worker.equipment import views as views_module
from cad_worker.equipment.scene import TooMuch
from cad_worker.equipment.views import read_views
from cad_worker.ezdxf_api import ezdxf


def _sheet(unit: int = 4) -> Any:
    """Planta de 800 x 700 con cuatro quemadores, y debajo su frente de 800 x 900."""
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = unit
    model = doc.modelspace()
    _box(model, 1000, 5000, 800, 700)
    for x in (1200, 1600):
        for y in (5200, 5500):
            model.add_circle((x, y), 120)
    _box(model, 1000, 3500, 800, 900)
    return doc


def _box(model: Any, x: float, y: float, w: float, h: float) -> None:
    model.add_lwpolyline([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], close=True)


def _read(doc: Any, tmp_path: Path) -> dict[str, Any]:
    path = tmp_path / "a.dxf"
    doc.saveas(path)
    return read_views(path)


def _sizes(answer: dict[str, Any]) -> list[tuple[float, float]]:
    return [(round(view["w"]), round(view["d"])) for view in answer["views"]]


def test_each_view_apart_and_centred(tmp_path: Path) -> None:
    doc = _sheet()
    model = doc.modelspace()
    model.add_line((1000, 5000), (1000, 5060))  # la manilla, a la izquierda y adelante
    model.add_linear_dim(base=(1000, 6000), p1=(1000, 5700), p2=(1800, 5700)).render()
    model.add_text("PLANTA", height=60).set_placement((1200, 4900))
    answer = _read(doc, tmp_path)
    assert answer["unit"] == 1
    assert _sizes(answer) == [(800, 700), (800, 900)]
    top = answer["views"][0]
    assert len(top["lines"]) >= 5
    # El frente queda abajo: con Y hacia abajo, es el lado positivo.
    assert any(line == pytest.approx([-400, 350, -400, 290]) for line in top["lines"])


def test_a_frame_around_the_views_and_a_corner_between_them(tmp_path: Path) -> None:
    doc = _sheet()
    model = doc.modelspace()
    for grow in (0, 60):  # doble marco
        _box(model, 200 - grow, 3000 - grow, 4000 + 2 * grow, 3300 + 2 * grow)
    model.add_line((600, 4750), (2300, 4750))
    model.add_line((2300, 4750), (2300, 3100))
    assert _sizes(_read(doc, tmp_path)) == [(4120, 3420), (800, 700), (800, 900)]


def test_an_outline_with_loose_parts_goes_first_and_whole(tmp_path: Path) -> None:
    doc = ezdxf.new("R2010")
    _box(doc.modelspace(), 0, 0, 800, 700)
    for x in (200, 600):
        doc.modelspace().add_circle((x, 350), 120)
    assert _sizes(_read(doc, tmp_path)) == [(800, 700), (239, 239), (239, 239)]


def test_a_drawing_that_is_a_block_and_hides_a_layer(tmp_path: Path) -> None:
    doc = ezdxf.new("R2010")
    doc.layers.add("EJES").off()
    block = doc.blocks.new("EQUIPO")
    _box(block, 0, 0, 60, 40)
    block.add_line((-500, 0), (500, 0), dxfattribs={"layer": "EJES"})
    doc.modelspace().add_blockref("EQUIPO", (900, 100), dxfattribs={"rotation": 90})
    doc.header["$INSUNITS"] = 5
    answer = _read(doc, tmp_path)
    assert answer["unit"] == 10
    assert _sizes(answer) == [(40, 60)]


def test_loose_marks_are_not_a_view_and_no_unit_is_said(tmp_path: Path) -> None:
    doc = _sheet(unit=0)
    doc.modelspace().add_line((5000, 5000), (5010, 5000))
    answer = _read(doc, tmp_path)
    assert answer["unit"] is None
    assert _sizes(answer) == [(800, 700), (800, 900)]


def test_too_much_detail_is_simplified_or_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    doc = _sheet()
    for i in range(1500):
        doc.modelspace().add_circle((1100 + i % 50 * 12, 5100 + i // 50 * 18), 2)
    answer = _read(doc, tmp_path)
    assert _sizes(answer) == [(800, 700), (800, 900)]
    assert all(sum(len(x) for x in v["lines"]) <= 2 * 6000 for v in answer["views"])
    monkeypatch.setattr(views_module, "MAX_LINES", 100)
    with pytest.raises(TooMuch):
        _read(doc, tmp_path)


def test_the_command_reads_a_dwg_and_says_when_it_is_broken(tmp_path: Path) -> None:
    def command(path: Path) -> tuple[int, dict[str, Any]]:
        done = subprocess.run(
            [sys.executable, "-I", "-m", "cad_worker.equipment"],
            input=json.dumps({"path": str(path), "views": True}).encode(),
            capture_output=True,
            timeout=60,
            check=False,
        )
        return done.returncode, json.loads(done.stdout)

    doc = ezdwg.new()
    corners = [(0, 0, 0), (600, 0, 0), (600, 400, 0), (0, 400, 0)]
    for a, b in zip(corners, corners[1:] + corners[:1], strict=True):
        doc.modelspace().add_line(a, b)
    path = tmp_path / "a.dwg"
    doc.save(str(path))
    code, answer = command(path)
    assert code == 0
    assert _sizes(answer) == [(600, 400)]
    path.write_bytes(b"AC1032" + b"\0" * 200)
    assert command(path) == (2, {"why": "damaged"})
    empty = tmp_path / "b.dxf"
    ezdxf.new().saveas(empty)
    assert command(empty)[1]["views"] == []
