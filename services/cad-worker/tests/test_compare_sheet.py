"""PDF que compara dos versiones de un plano."""

from __future__ import annotations

import base64
import copy
import io
import json
import subprocess
import sys
from typing import Any

import pdfplumber
import pytest
from cad_worker import compare_sheet
from PIL import Image

from .test_plan_sheet import _pt, _rect

LOOKS = {
    "added": {"colour": "#157347", "dash": [], "one": "agregado", "many": "agregados"},
    "moved": {"colour": "#1d4ed8", "dash": [], "one": "movido", "many": "movidos"},
    "removed": {"colour": "#b42318", "dash": [3, 2], "one": "quitado", "many": "quitados"},
}


def jpeg(width: int = 300, height: int = 200) -> str:
    output = io.BytesIO()
    Image.new("RGB", (width, height), "#88aacc").save(output, "JPEG")
    return base64.b64encode(output.getvalue()).decode()


def drawing() -> dict[str, Any]:
    text = {"at": _pt(1500, 1000), "size": 120, "lines": ["Mesón $5 $6"], "angle": 0}
    return {
        "bounds": {"min_x": -400, "min_y": -400, "max_x": 4400, "max_y": 3400},
        "text_mm": 120,
        "walls": [
            {"id": "w1", "kind": "existing", "polygon": _rect(0, 0, 4000, 150), "joints": []},
            {"id": "w2", "kind": "new", "polygon": _rect(0, 0, 150, 3000), "joints": []},
            {"id": "w3", "kind": "demolish", "polygon": _rect(0, 2850, 4000, 3000), "joints": []},
        ],
        "openings": [
            {
                "id": "o1",
                "type": "door",
                "gap": _rect(500, 0, 1400, 150),
                "lines": [[_pt(500, 150), _pt(500, 1050)]],
                "arcs": [
                    {
                        "center": _pt(500, 150),
                        "from": _pt(500, 1050),
                        "to": _pt(1400, 150),
                        "radius": 900,
                    }
                ],
            }
        ],
        "soffits": [{"id": "s1", "polygon": _rect(2000, 200, 3500, 900)}],
        "equipment": [
            {"id": "e1", "polygon": _rect(1000, 700, 2000, 1300), "overhead": False, "text": text}
        ],
        "dims": [
            {
                "a": _pt(0, 0),
                "b": _pt(4000, 0),
                "line_a": _pt(0, -300),
                "line_b": _pt(4000, -300),
                "value": 4000,
                "text": {"at": _pt(2000, -360), "size": 120, "angle": 0, "moved": False},
            }
        ],
        "notes": [{"id": "n1", "at": _pt(3000, 2000), "text": "Cocina", "area_m2": 11.4}],
        "rooms": [],
    }


def payload(**more: Any) -> dict[str, Any]:
    side = {
        "caption": "Versión 1 · 11-12-2026",
        "drawing": drawing(),
        "elements": [{"id": "k1", "state": "existing", "shapes": [_rect(3000, 2400, 3300, 2700)]}],
        "rooms": [],
        "marks": [
            {
                "n": 1,
                "kind": "moved",
                "id": "e1",
                "shapes": [_rect(1000, 700, 2000, 1300)],
                "at": _pt(1000, 700),
            }
        ],
    }
    base = {
        "title": {"company": "Techline", "name": "Cocina Ñuñoa"},
        "headline": "1 cambio: 1 movido",
        "notes": ["Los materiales no se comparan."],
        "looks": LOOKS,
        "legend": ["moved"],
        "view": drawing()["bounds"],
        "sides": [side, {**copy.deepcopy(side), "caption": "Versión 2 · 12-12-2026"}],
        "changes": [{"n": 1, "kind": "moved", "text": "El mesón se movió 1,20 m hacia la derecha"}],
        "pictures": [],
    }
    return {**base, **more}


def pages(data: bytes) -> list[str]:
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages:
            assert (round(page.width / 72 * 25.4), round(page.height / 72 * 25.4)) == (297, 210)
        return [page.extract_text() for page in pdf.pages]


def test_plans_and_list_without_pictures() -> None:
    plans, changes = pages(compare_sheet.export_comparison(payload()))
    for text in ("Versión 1 · 11-12-2026", "Versión 2 · 12-12-2026", "Cocina Ñuñoa", "Techline"):
        assert text in plans
    assert "1 cambio: 1 movido" in plans
    assert "11,4 m²" in plans and "4,00" in plans
    assert "no es un plano de construcción" in plans
    assert "El mesón se movió 1,20 m hacia la derecha" in changes
    assert "Los materiales no se comparan." in changes


def test_a_name_with_dollar_signs_is_not_a_formula() -> None:
    assert "Mesón $5 $6" in pages(compare_sheet.export_comparison(payload()))[0]


def test_pictures_get_their_own_page() -> None:
    pictures = [{"caption": "Versión 1", "jpeg": jpeg()}, {"caption": "Versión 2", "jpeg": jpeg()}]
    data = compare_sheet.export_comparison(payload(pictures=pictures))
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        assert [len(page.images) for page in pdf.pages] == [0, 2, 0]
        # Sin deformar: 300 × 200.
        image = pdf.pages[1].images[0]
        assert image["width"] / image["height"] == pytest.approx(1.5, rel=0.02)


def test_a_long_list_continues_and_loses_nothing() -> None:
    changes = [
        {"n": n, "kind": "added", "text": f"Se agregó la pieza número {n} " + "muy larga " * 25}
        for n in range(1, 41)
    ]
    _, *found = pages(compare_sheet.export_comparison(payload(changes=changes)))
    assert len(found) > 2
    text = " ".join(found)
    for n in range(1, 41):
        assert f"pieza número {n} " in text


def test_a_blank_version_says_so() -> None:
    data = payload()
    data["sides"][0]["drawing"] = {
        **drawing(),
        **{key: [] for key in ("walls", "equipment", "openings", "soffits", "dims", "notes")},
    }
    assert "En blanco" in pages(compare_sheet.export_comparison(data))[0]


@pytest.mark.parametrize(
    "bad",
    ["no es base64!", base64.b64encode(b"\xff\xd8\xff basura").decode()],
)
def test_a_broken_picture_is_refused(bad: str) -> None:
    with pytest.raises(compare_sheet.CompareError):
        compare_sheet.export_comparison(payload(pictures=[{"caption": "", "jpeg": bad}]))


def test_a_huge_picture_is_refused_before_opening_it() -> None:
    with pytest.raises(compare_sheet.CompareError, match="demasiado grande"):
        compare_sheet.export_comparison(
            payload(pictures=[{"caption": "", "jpeg": jpeg(6000, 2100)}])
        )


def test_a_png_is_refused_even_if_it_is_a_good_picture() -> None:
    output = io.BytesIO()
    Image.new("RGB", (10, 10)).save(output, "PNG")
    png = base64.b64encode(output.getvalue()).decode()
    with pytest.raises(compare_sheet.CompareError):
        compare_sheet.export_comparison(payload(pictures=[{"caption": "", "jpeg": png}]))


def test_runs_as_a_program_and_reports_bad_input() -> None:
    def run(text: str) -> subprocess.CompletedProcess[bytes]:
        return subprocess.run(
            [sys.executable, "-I", "-m", "cad_worker.compare_sheet"],
            input=text.encode(),
            capture_output=True,
            check=False,
        )

    assert run(json.dumps(payload())).stdout.startswith(b"%PDF")
    failed = run("{}")
    assert failed.returncode == 1 and failed.stdout == b""
