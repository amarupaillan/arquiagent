"""El 3D de un equipo en DWG. Todo es inventado: ningún archivo de un fabricante está en el repo."""

from __future__ import annotations

import base64
import io
import json
import math
import re
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import ezdwg
import pytest
from cad_worker.equipment import __main__ as command
from cad_worker.equipment import datastore
from cad_worker.equipment import scene as scene_module
from cad_worker.equipment.place import Place, insertion
from cad_worker.equipment.sab import BadSolid, Token, Vec, read_sab
from cad_worker.equipment.scene import GREY, NoVolume, _is_oversized, _material, read_scene
from cad_worker.equipment.step import StepFile, add_solid
from cad_worker.pdf_import.sandbox import CutOff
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
    lost = {"lostSolids": 0, "lostFaces": 0}
    assert answer["read"] == {"meshes": 1, "solids": 0, **lost, "unitless": True}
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


Records = list[tuple[str, list[Token]]]


def _sab(records: Records, *, version: int = 21800, paint: dict[int, int] | None = None) -> bytes:
    """Escribe SAB como lo hace AutoCAD, para no depender de archivos de nadie. `paint` dice qué
    registro lleva qué atributo."""
    out = bytearray(b"ASM BinaryFile4" + struct.pack("<4i", version, 0, 1, 0))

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
    for at, (name, tokens) in enumerate(records):
        *parts, last = name.split("-")
        for part in parts:
            put("part", part)
        put("id", last)
        # Los antiguos no llevan ni número ni historia; los atributos nunca llevan historia.
        extra: list[Token] = [] if version < 700 else [("i", -1), ("$", -1)]
        if name.endswith("attrib"):
            extra = extra[:1]
        for token in [("$", (paint or {}).get(at, -1)), *extra, *tokens]:
            put(*token)
        put("#", None)
    return bytes(out)


def _disc(curve: tuple[str, list[Token]], surface: tuple[str, list[Token]]) -> bytes:
    return _sab(_records(curve, surface))


def _records(curve: tuple[str, list[Token]], surface: tuple[str, list[Token]]) -> Records:
    """Una sola cara con un borde cerrado."""
    return [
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


def test_a_face_that_fails_gives_back_only_what_it_wrote() -> None:
    """La cara del medio alcanza a escribir un borde que también usa la última, y después falla."""
    records = _records(CIRCLE, PLANE)
    name, tokens = records[3]
    records[3] = (name, [("$", 11), *tokens[1:]])

    def coedge(after: int, edge: int) -> tuple[str, list[Token]]:
        links = [("$", after), ("$", after), ("$", -1), ("$", edge)]
        return "coedge", [*links, ("b", False), ("$", -1), ("$", -1)]

    edge = records[6]
    records += [
        (name, [("$", 12), ("$", 13), *tokens[2:]]),
        (name, [("$", -1), ("$", 14), *tokens[2:]]),
        ("loop", [("$", -1), ("$", 15), ("$", 11)]),
        ("loop", [("$", -1), ("$", 17), ("$", 12)]),
        coedge(16, 18),
        coedge(15, 19),
        coedge(17, 18),
        edge,
        (edge[0], [*edge[1][:5], ("$", 9), *edge[1][6:]]),
    ]
    out = StepFile()
    add_solid(out, read_sab(_sab(records)), Place(), RED)
    assert (out.faces, out.skipped) == (2, 1)
    text = out.text()
    assert text.count("EDGE_CURVE") == 2
    written = set(re.findall(r"^#(\d+)=", text, re.M))
    assert set(re.findall(r"#(\d+)", text)) == written


def test_an_old_solid_reads_like_a_new_one() -> None:
    """Coreco guarda en ACIS 4: sus registros no llevan ni número ni historia."""
    records = _records(CIRCLE, PLANE)
    blue = [("$", -1), ("$", -1), ("$", 3), ("d", 0.0), ("d", 0.0), ("d", 1.0)]
    records.append(("rgb_color-st-attrib", blue))
    texts = []
    for version in (400, 21800):
        out = StepFile()
        add_solid(out, read_sab(_sab(records, version=version, paint={3: 11})), Place(), RED)
        assert (out.faces, out.skipped) == (1, 0)
        texts.append(out.text())
    assert texts[0] == texts[1]
    assert "COLOUR_RGB('',0.,0.,1.)" in texts[0]


def test_running_out_of_time_or_memory_is_not_a_damaged_file(
    monkeypatch: pytest.MonkeyPatch, capsysbinary: pytest.CaptureFixture[bytes]
) -> None:
    def cut(*_: object, **__: object) -> bytes:
        raise CutOff("superó 60 s y se cortó")

    monkeypatch.setattr(command, "run_sandboxed", cut)
    monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(b"{}")))
    monkeypatch.setattr("signal.signal", lambda *_: None)
    assert command.main() == 2
    assert json.loads(capsysbinary.readouterr().out) == {"why": "too_heavy"}


def test_a_plane_that_does_not_say_where_it_starts() -> None:
    for normal in (UP, (1.0, 0.0, 0.0)):
        plane = ("plane-surface", [("v", ZERO), ("v", normal), ("v", ZERO), ("b", False)])
        assert "=PLANE(" in _step(_disc(CIRCLE, plane))


def test_the_filling_at_the_end_is_not_damage() -> None:
    whole = _disc(CIRCLE, PLANE)
    assert len(read_sab(whole + b"\0" * 20)) == 11
    # Coreco pierde hasta 28 letras del último registro y las deja en cero.
    assert len(read_sab(whole[:-6] + b"\0" * 6)) == 10
    with pytest.raises(BadSolid):  # Más que eso ya no es relleno: falta parte del equipo.
        read_sab(whole[:-200] + b"\0" * 200)


def test_a_cut_solid_is_refused() -> None:
    data = _disc(CIRCLE, PLANE)
    for bad in (b"", b"nada", data[: len(data) // 2 + 3], data[:40] + b"\xff" + data[41:]):
        with pytest.raises(BadSolid):
            read_sab(bad)


def test_solids_in_a_later_stretch_or_cut_in_pages(monkeypatch: pytest.MonkeyPatch) -> None:
    """Un almacén inventado: un sólido corto y uno en dos páginas."""
    short, long = b"ACIS BinaryFile corto", b"ASM BinaryFile4" + bytes(range(100))

    def segment(name: bytes, body: bytes, base: int = 0) -> bytes:
        head = struct.pack("<2s6s7i", b"\xac\xd5", name, 0, 0, 0, 0, 1, 0, 0)
        return (head + struct.pack("<i", base) + b"\x55" * 8 + body).ljust(256, b"\0")

    def store(pages: tuple[int, int]) -> bytes:
        cut = struct.pack("<IQI5I", 0xBB106BB1, len(long), 2, 40, 0, 0, 0, 0)
        cut += b"".join(struct.pack("<II", page, 0) for page in pages)
        records = struct.pack("<IIQI", 20, 1, 7, 0) + struct.pack("<IIQI", 20, 1, 9, 32)
        held = (struct.pack("<I", len(short)) + short).ljust(32, b"\0") + cut
        body = records.ljust(48, b"\0") + held
        halves = [
            segment(b"blob01", struct.pack("<QQiiQ", len(long), 0, i, 2, len(half)) + half)
            for i, half in enumerate((long[:60], long[60:]))
        ]
        parts = [segment(b"_data_", body, base=6), *halves]
        table = b"".join(struct.pack("<QI", 64 + 256 * i, 256) for i in range(3))
        head = struct.pack("<4s13i", b"jard", 64, 0, 0, 0, 0, 64 + 256 * 3, 0, 3, 0, 0, 0, 0, 0)
        return head.ljust(64, b"\0") + b"".join(parts) + segment(b"segidx", table)

    data = store((1, 2))
    monkeypatch.setattr("ezdwg.raw.list_section_locators", lambda _: [(datastore.SECTION, 0)])
    monkeypatch.setattr("ezdwg.raw.read_section_bytes", lambda *_: data)
    assert datastore.stored_solids("a.dwg") == {7: short, 9: long}
    # Una página que no está o un archivo cortado: ese sólido falta y los demás siguen.
    data = store((1, 90))
    assert datastore.stored_solids("a.dwg") == {7: short}
    for size in range(0, len(data), 37):
        data = store((1, 2))[:size]
        assert set(datastore.stored_solids("a.dwg")) <= {7, 9}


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
    # Coreco no firma los sólidos: se conoce por el nombre del bloque, que trae otros adentro.
    reader.inserts = {1: [scene_module._Insert("sgBrepBlock__7", turned)]}
    assert reader.standing("modelo").after(reader.inserts[1][0].place) == place
    # Sin esa firma se respeta cómo está puesto.
    reader.inserts = {1: [scene_module._Insert("pieza", turned)]}
    reader.solid_data = {2: b"ASM BinaryFile4 otro programa"}
    assert reader.standing("modelo") == Place()
    assert reader.inserts[1][0].place == turned
