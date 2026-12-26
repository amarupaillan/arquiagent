"""Las alturas que se leen de un corte en DXF. Los cortes los dibujamos aquí."""

from __future__ import annotations

import io
import json
import subprocess
import sys
from collections.abc import Sequence
from typing import Any

import pytest
from cad_worker.ezdxf_api import ezdxf
from cad_worker.section_read import Refused, read

Point = tuple[float, float]


def section(
    outline: Sequence[Point],
    heights: Sequence[tuple[float, float, str]] = (),
    units: int = 4,
) -> bytes:
    """`outline`: el piso, los muros y el cielo. `heights`: (x, altura, texto de la cota)."""
    doc = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = units
    msp = doc.modelspace()
    msp.add_lwpolyline(outline, close=True)
    for x, high, text in heights:
        msp.add_linear_dim(
            base=(x - 100, 0),
            p1=(x, 0),
            p2=(x, high),
            angle=90,
            text=text or "<>",
            override={"dimlfac": 1},
        ).render()
    stream = io.StringIO()
    doc.write(stream)
    return stream.getvalue().encode("utf-8")


GABLE = [(0, 0), (4000, 0), (4000, 2400), (2000, 3200), (0, 2400)]


def test_reads_the_heights_from_the_floor_and_where_they_are() -> None:
    answer = read(section(GABLE, [(0, 2400, ""), (2000, 3200, ""), (4000, 2400, "")]))
    assert [(h["at"], h["mm"]) for h in answer["heights"]] == [
        ("left", 2400),
        ("middle", 3200),
        ("right", 2400),
    ]
    assert answer["lines"] == [] and answer["curved"] is False


def test_the_written_number_wins_and_metres_without_units_are_understood() -> None:
    flat = [(0, 0), (4000, 0), (4000, 2400), (0, 2400)]
    answer = read(section(flat, [(0, 2400, "2,50")], units=0))
    assert answer["heights"] == [{"at": "left", "mm": 2500, "cota": "2,50", "drawn": 2400}]
    assert answer["lines"] == [[2400, 2400]]


def test_a_cota_that_cannot_be_read_gives_no_height() -> None:
    answer = read(section(GABLE, [(0, 2400, "alto?")]))
    assert answer["heights"] == [] and answer["unreadable"] == ["alto?"]


def test_without_cotas_nothing_is_invented() -> None:
    assert read(section(GABLE))["heights"] == []


def test_sill_heights_are_not_ceiling_heights() -> None:
    answer = read(section(GABLE, [(0, 900, ""), (4000, 2400, "")]))
    assert [h["mm"] for h in answer["heights"]] == [2400]


def test_an_arc_on_top_is_a_curve() -> None:
    doc: Any = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = 4
    msp = doc.modelspace()
    msp.add_lwpolyline(
        [(0, 0, 0), (4000, 0, 0), (4000, 2400, 0.2), (0, 2400, 0)], format="xyb", close=True
    )
    msp.add_linear_dim(
        base=(-100, 0), p1=(0, 0), p2=(0, 2400), angle=90, override={"dimlfac": 1}
    ).render()
    stream = io.StringIO()
    doc.write(stream)
    assert read(stream.getvalue().encode())["curved"] is True


def test_a_broken_file_is_refused_in_plain_words() -> None:
    with pytest.raises(Refused):
        read(b"esto no es un DXF")


def test_a_dimension_style_that_shows_other_units_is_read_as_shown() -> None:
    doc: Any = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = 6  # dibujado en metros, acotado en centímetros
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (4, 0), (4, 2.4), (0, 2.4)], close=True)
    msp.add_linear_dim(
        base=(-1, 0), p1=(0, 0), p2=(0, 2.4), angle=90, override={"dimlfac": 100}
    ).render()
    stream = io.StringIO()
    doc.write(stream)
    assert read(stream.getvalue().encode())["heights"] == [
        {"at": "left", "mm": 2400, "cota": "240", "drawn": 2.4}
    ]


def test_autocad_format_codes_are_not_part_of_the_number() -> None:
    answer = read(section(GABLE, [(0, 2400, "\\A1;2,40"), (4000, 2400, "{\\H0.8x;2,40}")]))
    assert [h["mm"] for h in answer["heights"]] == [2400, 2400]


@pytest.mark.parametrize(
    ("data", "code", "key"),
    [(section(GABLE, [(0, 2400, "")]), 0, "heights"), (b"nada", 2, "error")],
)
def test_the_command_reads_in_a_bounded_child(data: bytes, code: int, key: str) -> None:
    run = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.section_read"],
        input=data,
        capture_output=True,
        timeout=60,
        check=False,
    )
    assert run.returncode == code, run.stderr[-500:]
    assert key in json.loads(run.stdout)
