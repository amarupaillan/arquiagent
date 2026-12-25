"""El 3D de un equipo en DWG. Todo es inventado: ningún archivo de un fabricante está en el repo."""

from __future__ import annotations

import base64
import json
import math
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import ezdwg
import pytest
from cad_worker.equipment import scene as scene_module
from cad_worker.equipment.place import Place, insertion
from cad_worker.equipment.sab import BadSolid, Token, Vec, read_sab
from cad_worker.equipment.scene import GREY, NoVolume, _is_oversized, _material, read_scene
from cad_worker.equipment.step import StepFile, add_solid
from ezdxf.acis.entities import export_sab
from ezdxf.acis.mesh import body_from_mesh
from ezdxf.render import forms

RED = (1.0, 0.0, 0.0)
UP = (0.0, 0.0, 1.0)
ZERO = (0.0, 0.0, 0.0)


def _write(path: Path, *, flat: bool = False) -> Path:
    """Una tapa de 600 x 400 a 900 de alto, y una raya."""
    doc = ezdwg.new()
    model = doc.modelspace()
    model.add_line((0, 0, 0), (100, 0, 0))
    if not flat:
        model.add_3dface([(0, 0, 900), (600, 0, 900), (600, 400, 900), (0, 400, 900)])
    doc.save(str(path))
    return path


def _points(answer: dict[str, Any]) -> list[Vec]:
    raw = b"".join(base64.b64decode(mesh["position"]) for mesh in answer["meshes"])
    numbers = struct.unpack(f"<{len(raw) // 4}f", raw)
    return [(numbers[i], numbers[i + 1], numbers[i + 2]) for i in range(0, len(numbers), 3)]


def _command(path: Path) -> tuple[int, dict[str, Any]]:
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.equipment"],
        input=json.dumps({"path": str(path)}).encode(),
        capture_output=True,
        timeout=60,
        check=False,
    )
    return done.returncode, json.loads(done.stdout)


def test_faces_come_out_where_they_are(tmp_path: Path) -> None:
    code, answer = _command(_write(tmp_path / "a.dwg"))
    assert code == 0
    assert answer["step"] is None
    assert answer["read"] == {"meshes": 1, "solids": 0, "lostSolids": 0, "lostFaces": 0}
    points = _points(answer)
    assert len(points) == 6
    assert set(points) == {(0, 0, 900), (600, 0, 900), (600, 400, 900), (0, 400, 900)}


def test_a_drawing_and_a_broken_file_say_so(tmp_path: Path) -> None:
    flat = _write(tmp_path / "a.dwg", flat=True)
    with pytest.raises(NoVolume):
        read_scene(flat)
    assert _command(flat) == (2, {"why": "flat"})
    broken = tmp_path / "b.dwg"
    broken.write_bytes(b"AC1032" + b"\0" * 200)
    assert _command(broken) == (2, {"why": "damaged"})
    broken.write_bytes(flat.read_bytes()[:3000])
    assert _command(broken)[0] == 2


def test_the_original_is_not_touched(tmp_path: Path) -> None:
    path = _write(tmp_path / "a.dwg")
    before = path.read_bytes()
    read_scene(path)
    assert path.read_bytes() == before


def test_units() -> None:
    # Dice pulgadas y mide 33 metros: estaba en milímetros.
    assert _is_oversized(33_401.0, 25.4)
    assert not _is_oversized(1_700.0, 25.4)
    # En metros y grande de verdad: en milímetros no sería nada.
    assert not _is_oversized(9_000.0, 1000.0)


def test_the_layer_tells_the_material_and_not_its_pen() -> None:
    assert _material("PQ_GLASS_3D") != _material("PQ_BLACK_3D")
    assert _material("IQ_DARKGREY_3D") == _material("IQ_DARKGRAY_3D")
    assert _material("IQ_200_3D") == scene_module.STEEL
    assert _material("Capa 1") == GREY


def test_a_block_moves_turns_and_grows() -> None:
    place = insertion((10, 0, 0), (2, 2, 2), math.pi / 2, UP, (1, 0, 0))
    assert place.point((2, 0, 0)) == pytest.approx((10, 2, 0))
    assert place.scale == pytest.approx(2)
    assert not place.mirrored
    mirror = insertion(ZERO, (-1, 1, 1), 0.0, UP, ZERO)
    assert mirror.mirrored and mirror.scale == pytest.approx(1)
    assert insertion(ZERO, (1, 1, 3), 0.0, UP, ZERO).scale is None
    # Mirando a -Y, lo que era alto en el dibujo queda parado.
    standing = insertion(ZERO, (1, 1, 1), 0.0, (0, -1, 0), ZERO)
    assert standing.point((0, 5, 0)) == pytest.approx((0, 0, 5))


# ---- sólidos ----


def test_a_cube_written_by_another_program() -> None:
    cube = export_sab([body_from_mesh(forms.cube())], version=700)
    out = StepFile()
    add_solid(out, read_sab(bytes(cube)), Place((100, 0, 0), (0, 100, 0), (0, 0, 100)), RED)
    assert (out.faces, out.skipped) == (6, 0)
    assert len(set(out.corners)) == 8
    assert {abs(n) for corner in out.corners for n in corner} == {50.0}
    text = out.text()
    assert text.count("ADVANCED_FACE") == text.count("=PLANE(") == 6
    # Cada borde se escribe una vez, aunque lo compartan dos caras.
    assert text.count("EDGE_CURVE") == 12


def _sab(records: list[tuple[str, list[Token]]]) -> bytes:
    """Escribe SAB como lo hace AutoCAD, para no depender de archivos de nadie."""
    out = bytearray(b"ASM BinaryFile4" + struct.pack("<4i", 21800, 0, 1, 0))

    def put(kind: str, value: Any) -> None:
        match kind:
            case "s" | "id" | "part":
                text = str(value).encode()
                out.extend(bytes([{"s": 7, "id": 13, "part": 14}[kind], len(text)]) + text)
            case "$" | "i" | "e":
                out.extend(struct.pack("<Bi", {"$": 12, "i": 4, "e": 21}[kind], value))
            case "d":
                out.extend(struct.pack("<Bd", 6, value))
            case "v":
                out.extend(struct.pack("<B3d", 19, *value))
            case "b":
                out.append(10 if value else 11)
            case "{" | "}" | "#":
                out.append({"{": 15, "}": 16, "#": 17}[kind])

    for token in (
        ("s", "prueba"),
        ("s", "ASM"),
        ("s", "hoy"),
        ("d", 1.0),
        ("d", 1e-6),
        ("d", 1e-9),
    ):
        put(*token)
    for name, tokens in records:
        *parts, last = name.split("-")
        for part in parts:
            put("part", part)
        put("id", last)
        for token in [("$", -1), ("i", -1), ("$", -1), *tokens]:
            put(*token)
        put("#", None)
    return bytes(out)


def _disc(curve: tuple[str, list[Token]], surface: tuple[str, list[Token]]) -> bytes:
    """Una sola cara con un borde cerrado."""
    return _sab(
        [
            ("body", [("$", 1), ("$", -1), ("$", -1)]),
            ("lump", [("$", -1), ("$", 2), ("$", 0)]),
            ("shell", [("$", -1), ("$", -1), ("$", 3), ("$", -1), ("$", 1)]),
            (
                "face",
                [("$", -1), ("$", 4), ("$", 2), ("$", -1), ("$", 9), ("b", False), ("b", False)],
            ),
            ("loop", [("$", -1), ("$", 5), ("$", 3)]),
            (
                "coedge",
                [("$", 5), ("$", 5), ("$", -1), ("$", 6), ("b", False), ("$", 4), ("$", -1)],
            ),
            (
                "edge",
                [("$", 7), ("d", 0.0), ("$", 7), ("d", 6.28), ("$", 5), ("$", 10), ("b", False)],
            ),
            ("vertex", [("$", 6), ("i", 0), ("$", 8)]),
            ("point", [("v", (5.0, 0.0, 0.0))]),
            surface,
            curve,
        ]
    )


PLANE = ("plane-surface", [("v", ZERO), ("v", UP), ("v", (1.0, 0.0, 0.0)), ("b", False)])
CIRCLE = ("ellipse-curve", [("v", ZERO), ("v", UP), ("v", (5.0, 0.0, 0.0)), ("d", 1.0)])


def _step(data: bytes, place: Place | None = None) -> str:
    out = StepFile()
    add_solid(out, read_sab(data), place or Place(), RED)
    assert (out.faces, out.skipped) == (1, 0)
    return out.text()


def test_a_circle_grows_with_its_block() -> None:
    double = Place((2, 0, 0), (0, 2, 0), (0, 0, 2))
    text = _step(_disc(CIRCLE, PLANE), double)
    assert ",10.);" in next(line for line in text.splitlines() if "CIRCLE(" in line)


@pytest.mark.parametrize(
    ("sine", "cosine", "kind", "same"),
    [
        (0.0, 1.0, "CYLINDRICAL_SURFACE", ".T."),
        (0.0, -1.0, "CYLINDRICAL_SURFACE", ".F."),
        (0.5, math.sqrt(0.75), "CONICAL_SURFACE", ".T."),
        (-0.5, math.sqrt(0.75), "CONICAL_SURFACE", ".T."),
    ],
)
def test_a_tube_and_a_cone_keep_their_outside(
    sine: float, cosine: float, kind: str, same: str
) -> None:
    around: list[Token] = [("v", ZERO), ("v", UP), ("v", (5.0, 0.0, 0.0)), ("d", 1.0)]
    cone: list[Token] = [*around, ("b", False), ("d", sine), ("d", cosine), ("d", 5.0)]
    text = _step(_disc(CIRCLE, ("cone-surface", cone)))
    assert kind in text
    face = next(line for line in text.splitlines() if "ADVANCED_FACE" in line)
    assert face.endswith(f"{same});")


def _nubs(points: list[Vec], *, name: str = "exactcur") -> list[Token]:
    knots: list[Token] = [("i", 2), ("d", 0.0), ("i", 3), ("d", 1.0), ("i", 3)]
    head: list[Token] = [("id", name), ("e", 0), ("id", "nubs"), ("i", 3), ("e", 0)]
    return [("{", None), *head, *knots, *(("d", n) for p in points for n in p), ("}", None)]


def test_a_free_curve_and_the_one_that_points_to_it() -> None:
    points: list[Vec] = [(5, 0, 0), (0, 9, 0), (-9, 0, 0), (5, 0, 0)]
    text = _step(_disc(("intcurve-curve", [("b", False), *_nubs(points)]), PLANE))
    curve = next(line for line in text.splitlines() if "B_SPLINE_CURVE" in line)
    # Los extremos llevan una vez más que en ACIS.
    assert "(4,4),(0.,1.)" in curve
    ref: list[Token] = [("{", None), ("id", "ref"), ("i", 0), ("}", None)]
    held = _disc(("intcurve-curve", [("b", True), *ref]), PLANE)
    with_first = _sab([("intcurve-curve", [("b", False), *_nubs(points)])])
    head = len(_sab([]))
    # La forma está en un registro anterior: los demás se corren un lugar.
    moved = read_sab(with_first + held[head:])
    assert len(moved) == 12
    out = StepFile()
    records = moved[1:]
    from cad_worker.equipment import step

    body = step._Body(out, moved, Place(), RED)
    assert body.inside(records[-1])[0] == ("id", "exactcur")


def test_what_is_not_understood_is_counted_and_the_rest_stays() -> None:
    out = StepFile()
    odd = ("rara-surface", [("v", ZERO)])
    add_solid(out, read_sab(_disc(CIRCLE, odd)), Place(), RED)
    assert (out.faces, out.skipped, out.shells) == (0, 1, [])


def test_a_cut_solid_is_refused() -> None:
    data = _disc(CIRCLE, PLANE)
    for bad in (b"", b"nada", data[: len(data) // 2 + 3], data[:40] + b"\xff" + data[41:]):
        with pytest.raises(BadSolid):
            read_sab(bad)


def test_a_part_exported_lying_down_is_stood_up() -> None:
    """Un solo bloque, girado al azar, con la firma del programa que lo exportó."""
    reader = scene_module._Reader(Path("no-se-abre.dwg"))
    insert = scene_module._Entity(1, "INSERT", None, 256, None)
    solid = scene_module._Entity(2, "BODY", None, 256, None)
    reader.blocks = {"modelo": [insert], "pieza": [solid]}
    turned = insertion((3, 4, 0), (0.001, 0.001, 0.001), 3.6, UP, ZERO)
    reader.inserts = {1: [scene_module._Insert("pieza", turned)]}
    reader.solid_data = {2: b"ACIS BinaryFile " + scene_module.EXPORTER}
    place = reader.standing("modelo").after(reader.inserts[1][0].place)
    # El alto (Y) sube, y el frente (Z) mira a -Y, como en cualquier plano.
    assert place.point((0, 1000, 0)) == pytest.approx((0, 0, 1))
    assert place.point((0, 0, 1000)) == pytest.approx((0, -1, 0))
    # Sin esa firma se respeta cómo está puesto.
    reader.inserts = {1: [scene_module._Insert("pieza", turned)]}
    reader.solid_data = {2: b"ASM BinaryFile4 otro programa"}
    assert reader.standing("modelo") == Place()
    assert reader.inserts[1][0].place == turned
