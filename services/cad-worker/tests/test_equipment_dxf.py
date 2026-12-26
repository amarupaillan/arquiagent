"""El 3D de un equipo en DXF. Todo es inventado: ningún archivo de un fabricante está en el repo."""

from __future__ import annotations

import base64
import json
import math
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
from cad_worker.equipment.place import Place
from cad_worker.equipment.sab import BadSolid, Record, Token, Vec, read_sab
from cad_worker.equipment.sat import read_sat
from cad_worker.equipment.scene import NoVolume, Scene, read_scene
from cad_worker.equipment.step import StepFile, add_solid
from cad_worker.ezdxf_api import ezdxf
from ezdxf.acis.dxf import export_dxf
from ezdxf.acis.mesh import body_from_mesh
from ezdxf.render import forms

from tests.test_equipment import CIRCLE, PLANE, RED, UP, ZERO, Records, _nubs, _records, _sab


def _new(version: str = "R2010", unit: int = 4) -> Any:
    doc = ezdxf.new(version)
    doc.header["$INSUNITS"] = unit
    return doc


def _read(doc: Any, tmp_path: Path) -> Scene:
    path = tmp_path / "equipo.dxf"
    doc.saveas(path)
    return read_scene(path)


def _box(scene: Scene) -> tuple[Vec, Vec]:
    points = [p for corners in scene.triangles.values() for p in corners] + scene.step.corners
    low, high = (tuple(f(p[k] for p in points) for k in range(3)) for f in (min, max))
    return pytest.approx(low), pytest.approx(high)  # type: ignore[return-value]


def _command(path: Path) -> tuple[int, dict[str, Any]]:
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.equipment"],
        input=json.dumps({"path": str(path)}).encode(),
        capture_output=True,
        timeout=60,
        check=False,
    )
    return done.returncode, json.loads(done.stdout)


def test_every_kind_of_face_counts(tmp_path: Path) -> None:
    box = forms.cube().scale(600, 400, 900)
    for draw in ("render_3dfaces", "render_polyface", "render_mesh"):
        doc = _new()
        getattr(box, draw)(doc.modelspace())
        scene = _read(doc, tmp_path)
        assert _box(scene) == ((-300, -200, -450), (300, 200, 450))
        assert sum(len(x) for x in scene.triangles.values()) == 12 * 3
        assert not scene.unitless
    doc = _new()
    net = doc.modelspace().add_polymesh((3, 2))
    for i in range(3):
        for j in range(2):
            net.set_mesh_vertex((i, j), (i * 100, j * 50, 0))
    assert _box(_read(doc, tmp_path)) == ((0, 0, 0), (200, 50, 0))


def test_a_block_goes_where_it_was_put(tmp_path: Path) -> None:
    doc = _new(unit=5)
    block = doc.blocks.new("Pata", base_point=(1, 0, 0))
    block.add_3dface([(1, 0, 0), (2, 0, 0), (2, 3, 0), (1, 3, 0)])
    model = doc.modelspace()
    model.add_blockref("PATA", (10, 0, 0), dxfattribs={"rotation": 90, "zscale": 2})
    assert _box(_read(doc, tmp_path)) == ((70, 0, 0), (100, 10, 0))
    model.add_blockref(
        "pata", (0, 0, 0), dxfattribs={"column_count": 3, "column_spacing": 20, "row_count": 1}
    )
    scene = _read(doc, tmp_path)
    assert _box(scene) == ((0, 0, 0), (410, 30, 0))
    assert scene.meshes == 4


def test_what_is_hidden_or_on_the_sheet_is_not_taken(tmp_path: Path) -> None:
    face = [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)]
    doc = _new()
    doc.layers.add("APAGADA").off()
    doc.layers.add("CONGELADA").freeze()
    doc.layers.add("PQ_BLACK_3D")
    model = doc.modelspace()
    model.add_3dface(face, dxfattribs={"layer": "apagada"})
    model.add_3dface(face, dxfattribs={"layer": "CONGELADA"})
    model.add_3dface(face, dxfattribs={"invisible": 1})
    doc.paperspace().add_3dface(face)
    with pytest.raises(NoVolume):
        _read(doc, tmp_path)
    model.add_3dface(face, dxfattribs={"layer": "pq_black_3d"})
    assert list(_read(doc, tmp_path).triangles) == [(0.12, 0.12, 0.13)]


@pytest.mark.parametrize("version", ["R2000", "R2010", "R2013", "R2018"])
def test_a_solid_in_text_or_in_binary(tmp_path: Path, version: str) -> None:
    doc = _new(version, unit=0)
    solid = doc.modelspace().add_3dsolid()
    export_dxf(solid, [body_from_mesh(forms.cube().scale_uniform(100))])
    scene = _read(doc, tmp_path)
    assert (scene.solids, scene.lost, scene.step.faces, scene.step.skipped) == (1, 0, 6, 0)
    assert _box(scene) == ((-50, -50, -50), (50, 50, 50))
    assert scene.unitless


def _sat(records: Records, *, version: int) -> list[str]:
    """El mismo sólido que `_sab`, escrito como texto."""
    senses = {"spline-surface": ("forward", "reversed")}
    lines = [f"{version} 0 1 0", "@6 prueba @3 ASM @3 hoy", "1 1e-06 1e-09"]
    for name, tokens in records:
        words = [name, "$-1"]
        if version >= 700:
            words += ["-1"] if name.endswith("attrib") else ["-1", "$-1"]
        for kind, value in tokens:
            match kind:
                case "$":
                    words.append(f"${value}")
                case "v":
                    words += [f"{part:.17g}" for part in value]
                case "b":
                    words.append(senses.get(name, ("forward", "reversed"))[value])
                case "s":
                    words.append(f"@{len(value)} {value}")
                case "e":
                    words.append("open")
                case "{" | "}":
                    words.append(kind)
                case "d":
                    words.append(f"{value:.17g}")
                case _:
                    words.append(str(value))
        # Un registro puede seguir en la línea de abajo.
        half = len(words) // 2
        lines += [" ".join(words[:half]), " ".join([*words[half:], "#"])]
    return [*lines, "End-of-ACIS-data"]


def _step(records: list[Record]) -> str:
    out = StepFile()
    add_solid(out, records, Place(), RED)
    assert (out.faces, out.skipped) == (1, 0)
    return out.text()


X: Vec = (1.0, 0.0, 0.0)
SLOPE = math.sqrt(0.5)
SURFACES: list[tuple[str, list[Token]]] = [
    PLANE,
    (
        "cone-surface",
        [("v", ZERO), ("v", UP), ("v", (5.0, 0.0, 0.0)), ("d", 1.0), ("d", SLOPE), ("d", SLOPE)],
    ),
    ("sphere-surface", [("v", ZERO), ("d", 5.0), ("v", X), ("v", UP), ("b", False)]),
    ("torus-surface", [("v", ZERO), ("v", UP), ("d", 4.0), ("d", 1.0), ("v", X), ("b", False)]),
    (
        "spline-surface",
        [
            ("b", True),
            ("{", None),
            ("id", "rotsur"),
            ("id", "ellipse"),
            ("v", (5.0, 0.0, 0.0)),
            ("v", (0.0, 1.0, 0.0)),
            ("v", X),
            ("d", 1.0),
            ("id", "I"),
            ("id", "I"),
            ("v", ZERO),
            ("v", UP),
            ("}", None),
        ],
    ),
]


@pytest.mark.parametrize("version", [400, 21800])
@pytest.mark.parametrize("surface", SURFACES, ids=lambda surface: surface[0])
def test_the_text_says_the_same_as_the_binary(
    surface: tuple[str, list[Token]], version: int
) -> None:
    records = _records(CIRCLE, surface)
    said = _step(read_sat(_sat(records, version=version)))
    assert said == _step(read_sab(_sab(records, version=version)))


def test_a_free_curve_in_text() -> None:
    points: list[Vec] = [(5, 0, 0), (0, 5, 0), (-5, 0, 0), (5, 0, 0)]
    curve = ("intcurve-curve", [("b", False), *_nubs(points)])
    records = _records(curve, PLANE)
    said = _step(read_sat(_sat(records, version=21800)))
    assert said == _step(read_sab(_sab(records)))


def test_a_text_can_carry_anything_and_a_limit_is_not_a_measure() -> None:
    lines = [
        "400 0 1 0",
        "@1 a",
        "1 1e-6 1e-9",
        "-0 name-attrib $-1 $-1 @9 a # } 5 $ #",
        "-1 straight-curve $-1 0 0 0 1 0 0 F 5 F 6.28 #",
    ]
    name, line = read_sat(lines)
    assert name.of("s") == ["a # } 5 $"]
    assert line.of("v") == [ZERO, X]
    assert line.of("d") == []


def test_a_broken_text_is_refused() -> None:
    bad: list[list[str]] = [
        [],
        ["hola"],
        ["700 0 1 0", "", "", "point $-1 -1 $-1 1 2 #"],
    ]
    for lines in bad:
        with pytest.raises(BadSolid):
            read_sat(lines)


def test_flat_empty_and_broken_files_say_so(tmp_path: Path) -> None:
    doc = _new()
    doc.modelspace().add_lwpolyline([(0, 0), (600, 0), (600, 400)], close=True)
    path = tmp_path / "a.dxf"
    doc.saveas(path)
    assert _command(path) == (2, {"why": "flat"})
    whole = path.read_bytes()
    for bad in (b"", b"no es un dibujo", b"\0" * 500, whole[: len(whole) // 3]):
        path.write_bytes(bad)
        assert _command(path) == (2, {"why": "damaged"}), bad[:20]


def test_a_cut_file_says_that_it_lacks_parts(tmp_path: Path) -> None:
    doc = _new()
    doc.modelspace().add_3dface([(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)])
    path = tmp_path / "a.dxf"
    doc.saveas(path)
    whole = path.read_text()
    path.write_text(whole[: whole.index("OBJECTS") + 500])
    scene = read_scene(path)
    assert (scene.meshes, scene.lost) == (1, 1)


def test_the_command_reads_text_and_binary(tmp_path: Path) -> None:
    doc = _new()
    doc.modelspace().add_3dface([(0, 0, 900), (600, 0, 900), (600, 400, 900), (0, 400, 900)])
    path = tmp_path / "a.dxf"
    for form in ("asc", "bin"):
        doc.saveas(path, fmt=form)
        code, answer = _command(path)
        assert code == 0
        raw = base64.b64decode(answer["meshes"][0]["position"])
        numbers = struct.unpack(f"<{len(raw) // 4}f", raw)
        assert (max(numbers[0::3]), max(numbers[1::3]), max(numbers[2::3])) == (600, 400, 900)
