"""`plan_import`: un plano exportado de CAD entra con sus medidas reales.

Las muestras son planos inventados con su verdad al lado (`cad_samples`): prueban la lógica, no la
precisión sobre planos de verdad (D32)."""

from __future__ import annotations

import base64
import io
import json
import os
import re
import subprocess
import sys
import time
from functools import cache
from pathlib import Path
from tempfile import mkdtemp
from typing import Any

import pypdfium2 as pdfium
import pytest
from cad_worker.plan_import.photo import to_jpeg
from cad_worker.plan_import.read import answer
from ezdxf.filemanagement import new
from PIL import Image

from tests.cad_samples import SAMPLES, Sample, convert
from tests.plan_import_score import score

BY_NAME = {s.name: s for s in SAMPLES}
READABLE = [
    "rectangulo",
    "cocina_l",
    "recintos",
    "muro_inclinado",
    "reducido",
    "cargado",
    "planta_elevacion",
]
# Sus cotas no dicen en qué unidad están (no la declara, o declara pulgadas): se pregunta el tamaño.
UNSURE_IN_CAD = {"recintos", "muro_inclinado"}
# Lo que todavía no lee: la campana de 5,6 m (el máximo es 5) y el porte de seis mesas con sillas.
EQUIPMENT_MISSED = {"cargado": 7}
FOLDER = Path(mkdtemp(prefix="plan-import-"))


@cache
def file(name: str, kind: str) -> Path:
    path = FOLDER / f"{name}.{kind}"
    getattr(BY_NAME[name], f"write_{kind}")(path)
    return path


@cache
def read(name: str, kind: str) -> dict[str, Any]:
    return answer({"path": str(file(name, kind)), "kind": kind})


@pytest.mark.parametrize("kind", ["pdf", "dxf"])
@pytest.mark.parametrize("name", READABLE)
def test_walls_openings_and_equipment_have_their_real_size(name: str, kind: str) -> None:
    sample: Sample = BY_NAME[name]
    out = read(name, kind)
    assert out["status"] == "ready"
    assert out["scale"]["sure"] != (kind == "dxf" and name in UNSURE_IN_CAD), out["scale"]
    found = score(out, sample.truth, sample.pdf_placement if kind == "pdf" else None)
    assert found.walls == found.walls_total, found.missing
    assert not found.walls_extra
    assert found.worst_mm <= (3.0 if kind == "pdf" else 0.5)
    assert found.openings == found.openings_total, found.missing
    assert found.openings_extra == 0
    assert found.equipment >= found.equipment_total - EQUIPMENT_MISSED.get(name, 0) - (
        name == "recintos" and kind == "pdf"  # el inodoro sin nombre
    ), found.missing
    assert found.columns == found.columns_total or kind == "pdf"


def test_a_reduced_print_follows_the_dimensions_not_the_title_block() -> None:
    sample = BY_NAME["reducido"]
    out = read("reducido", "pdf")
    assert out["scale"]["ratio"] != sample.printed_ratio
    assert out["scale"]["mm_per_unit"] == pytest.approx(sample.real_ratio * 25.4 / 72, rel=0.002)
    assert any("otro tamaño" in n for n in out["notes"])


def test_the_page_with_the_plan_is_picked_and_can_be_changed() -> None:
    sample = BY_NAME["planta_elevacion"]
    out = read("planta_elevacion", "pdf")
    assert out["page"] == sample.plan_page
    assert len(out["pages"]) == sample.pages
    path = str(file("planta_elevacion", "pdf"))
    assert answer({"path": path, "kind": "pdf", "page": 0})["page"] == 0
    with pytest.raises(ValueError, match="no tiene página"):
        answer({"path": path, "kind": "pdf", "page": 99})


def test_without_text_it_asks_and_a_known_measure_is_enough() -> None:
    sample = BY_NAME["sin_texto"]
    out = read("sin_texto", "pdf")
    assert out["status"] == "needs_scale"
    assert out["scale"] is None and out["ops"] == []
    assert out["trace"]["paths"], "la vista previa se necesita para marcar los dos puntos"
    wall = max(sample.truth.walls, key=lambda w: w.length)
    a, b = sample.pdf_placement.apply(wall.a), sample.pdf_placement.apply(wall.b)
    asked = {"kind": "measure", "a": a, "b": b, "mm": wall.length}
    path = str(file("sin_texto", "pdf"))
    measured = answer({"path": path, "kind": "pdf", "page": out["page"], "scale": asked})
    found = score(measured, sample.truth, sample.pdf_placement)
    assert measured["status"] == "ready" and found.walls == found.walls_total, found.missing
    assert found.worst_mm <= 5.0


def test_a_scan_is_told_apart() -> None:
    out = read("escaneado", "pdf")
    assert out["status"] == "scanned"
    assert out["ops"] == []


def test_only_a_part_of_the_sheet_can_be_read() -> None:
    sample = BY_NAME["cocina_l"]
    x0, y0, x1, y1 = sample.truth.box()
    a = sample.pdf_placement.apply((x0 - 1200, y0 - 1200))
    b = sample.pdf_placement.apply((x1 + 1200, y1 + 1200))
    area = [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]
    out = answer({"path": str(file("cocina_l", "pdf")), "kind": "pdf", "area": area})
    found = score(out, sample.truth, sample.pdf_placement)
    assert found.walls == found.walls_total and not found.walls_extra
    empty = answer({"path": str(file("cocina_l", "pdf")), "kind": "pdf", "area": [1, 1, 2, 2]})
    assert empty["status"] == "empty"


@pytest.mark.parametrize("kind", ["pdf", "dxf"])
@pytest.mark.parametrize("name", READABLE)
def test_every_operation_has_its_piece_and_the_answer_is_json(name: str, kind: str) -> None:
    out = read(name, kind)
    assert [p["id"] for p in out["pieces"]] == [o["id"] for o in out["ops"]]
    json.dumps(out, allow_nan=False)
    walls = {o["id"] for o in out["ops"] if o["op"] == "wall.add"}
    assert all(o["wall_id"] in walls for o in out["ops"] if o["op"] == "opening.add")
    assert all(p["why"] for p in out["pieces"] if p["sure"] == "assumed")


def _run(request: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.plan_import"],
        input=json.dumps(request).encode(),
        capture_output=True,
        timeout=120,
    )
    return done.returncode, json.loads(done.stdout)


def test_the_command_reads_and_rejects(tmp_path: Path) -> None:
    code, out = _run({"path": str(file("rectangulo", "pdf")), "kind": "pdf"})
    assert code == 0 and out["status"] == "ready"
    broken = tmp_path / "roto.pdf"
    broken.write_bytes(b"%PDF-1.7\nesto no es un plano")
    code, out = _run({"path": str(broken), "kind": "pdf"})
    assert code == 2 and out["error"]


# ---------- Los demás formatos ----------


@cache
def converted(name: str, kind: str) -> Path:
    path = FOLDER / f"{name}.{kind}"
    if kind == "dwg":
        return convert.dxf_to_dwg(file(name, "dxf"), path)
    if kind == "dwfx":
        return convert.pdf_to_dwfx(file(name, "pdf"), path)
    return convert.pdf_to_svg(file(name, "pdf"), path, BY_NAME[name].plan_page)


@pytest.mark.parametrize("kind", ["dwg", "dwfx", "svg"])
@pytest.mark.parametrize("name", READABLE)
def test_every_format_reads_the_same_plan(name: str, kind: str) -> None:
    sample = BY_NAME[name]
    out = answer({"path": str(converted(name, kind)), "kind": kind})
    assert out["status"] == "ready" and out["kind"] == kind
    assert out["scale"]["sure"] != (kind == "dwg" and name in UNSURE_IN_CAD), out["scale"]
    found = score(out, sample.truth, None if kind == "dwg" else sample.pdf_placement)
    assert found.walls == found.walls_total and not found.walls_extra, found.missing
    assert found.worst_mm <= (0.5 if kind == "dwg" else 3.0)
    assert found.openings == found.openings_total and not found.openings_extra, found.missing
    assert found.equipment >= found.equipment_total - EQUIPMENT_MISSED.get(name, 0) - 1
    assert out["scale_by"] == ("unit" if kind == "dwg" else "ratio")
    if kind == "dwfx":
        assert (out["page"], len(out["pages"])) == (sample.plan_page, sample.pages)


def test_a_dwg_keeps_its_units_layers_and_dimensions() -> None:
    out = answer({"path": str(converted("cocina_l", "dwg")), "kind": "dwg"})
    truth = read("cocina_l", "dxf")
    assert out["scale"]["mm_per_unit"] == truth["scale"]["mm_per_unit"] == 10
    assert (out["scale"]["agree"], out["scale"]["total"]) == (17, 17)
    assert not list(FOLDER.glob("*.convertido.dxf"))


def test_a_sheet_without_real_size_never_uses_the_printed_scale(tmp_path: Path) -> None:
    """Un SVG en píxeles, o un DWF convertido: el "1:50" de la lámina no dice la verdad."""
    loose = convert.pdf_to_svg(file("cocina_l", "pdf"), tmp_path / "x.svg", 0, sized=False)
    out = answer({"path": str(loose), "kind": "svg"})
    assert out["scale_by"] is None and out["scale"]["ratio"] is None
    assert out["scale"]["source"] == "dimensions"
    resized = tmp_path / "x.pdf"
    doc = pdfium.PdfDocument(str(file("rectangulo", "pdf")))
    doc.save(str(resized))
    raw = resized.read_bytes()
    resized.write_bytes(raw + _creator_update(raw, "arquiagent-dwf"))
    out = answer({"path": str(resized), "kind": "pdf"})
    assert out["scale_by"] is None and out["scale"]["ratio"] is None
    with pytest.raises(ValueError, match="Marque una medida"):
        ratio = {"kind": "ratio", "n": 50}
        answer({"path": str(resized), "kind": "pdf", "scale": ratio})


def _creator_update(raw: bytes, creator: str) -> bytes:
    """Agrega al final del PDF un /Info con ese /Creator (actualización incremental)."""
    size = max(int(n) for n in re.findall(rb"/Size\s+(\d+)", raw))
    root = re.findall(rb"/Root\s+(\d+ \d+ R)", raw)[-1].decode()
    before = int(re.findall(rb"startxref\s+(\d+)", raw)[-1])
    at = len(raw) + 1
    body = f"\n{size} 0 obj\n<</Creator({creator})>>\nendobj\n"
    table = f"xref\n{size} 1\n{at:010d} 00000 n \n"
    trailer = f"trailer\n<</Size {size + 1}/Root {root}/Info {size} 0 R/Prev {before}>>\n"
    return f"{body}{table}{trailer}startxref\n{len(raw) + len(body)}\n%%EOF\n".encode()


@pytest.mark.parametrize("kind", ["dwg", "dwfx", "svg", "photo"])
def test_a_broken_file_is_explained(kind: str, tmp_path: Path) -> None:
    for number, content in enumerate((b"", b"AC1032 basura", b"PK\x03\x04 basura", b"<svg><g>")):
        path = tmp_path / f"{number}.{kind}"
        path.write_bytes(content)
        with pytest.raises(ValueError) as said:
            _ = to_jpeg(path) if kind == "photo" else answer({"path": str(path), "kind": kind})
        assert "Traceback" not in str(said.value) and str(said.value)[0].isupper()


def test_an_xml_bomb_does_not_grow(tmp_path: Path) -> None:
    levels = "".join(f'<!ENTITY a{i} "{f"&a{i - 1};" * 10}">' for i in range(1, 12))
    bomb = f'<!DOCTYPE svg [<!ENTITY a0 "ja">{levels}]><svg width="9mm" height="9mm">&a11;</svg>'
    path = tmp_path / "x.svg"
    path.write_text(bomb)
    with pytest.raises(ValueError):
        answer({"path": str(path), "kind": "svg"})


@pytest.mark.parametrize("name", ["foto.heic", "foto.tiff"])
def test_a_photo_the_browser_cannot_open_becomes_jpeg(name: str) -> None:
    sample = Path(__file__).with_name("photo_samples") / name
    code, out = _run({"path": str(sample), "kind": "photo"})
    assert code == 0
    with Image.open(io.BytesIO(base64.b64decode(out["jpeg"]))) as image:
        assert image.format == "JPEG" and image.size == (64, 48)


def _room(path: Path, dims: tuple[float, ...], unit: int, layer: str = "MUROS") -> dict[str, Any]:
    """Un local de `dims[0]` por `dims[1]` con sus cotas, en un DXF que declara esa unidad."""
    w, h, n = dims
    t, big = h / 16, h / 20
    doc = new("R2010", setup=True)
    doc.header["$INSUNITS"] = unit
    m = doc.modelspace()
    on = {"layer": layer}
    m.add_lwpolyline([(0, 0), (w, 0), (w, h), (0, h)], close=True, dxfattribs=on)
    m.add_lwpolyline([(-t, -t), (w + t, -t), (w + t, h + t), (-t, h + t)], close=True)
    look = {"dimtxt": big, "dimasz": big, "dimdec": 0, "dimexe": big / 2, "dimexo": big / 2}
    for a, b, base, angle in (
        ((0, 0), (w, 0), (0, -h / 5), 0),
        ((0, 0), (0, h), (-h / 5, 0), 90),
        ((0, h), (n, h), (0, h * 1.2), 0),
        ((n, h), (w, h), (0, h * 1.2), 0),
    ):
        m.add_linear_dim(
            base=base, p1=a, p2=b, angle=angle, dimstyle="Standard", override=look
        ).render()
    doc.saveas(path)
    return answer({"path": str(path), "kind": "dxf"})["scale"]  # type: ignore[no-any-return]


NONE, INCH, MM, CM = 0, 1, 4, 5


@pytest.mark.parametrize(
    ("dims", "unit", "scale", "sure"),
    [
        ((3200, 2400, 900), MM, 1, True),
        ((3200, 2400, 900), NONE, 1, False),  # calza igual en centímetros, y daría 32 m
        ((1200, 900, 500), MM, 1, False),
        ((320, 240, 90), CM, 10, True),
        ((320, 240, 90), NONE, 10, True),
        ((1200, 1000, 600), NONE, 10, False),
        ((394, 236, 60), INCH, 10, False),  # no se sabe si miente el archivo
    ],
)
def test_a_unit_nobody_can_tell_is_never_sure(
    dims: tuple[float, ...], unit: int, scale: float, sure: bool, tmp_path: Path
) -> None:
    found = _room(tmp_path / "x.dxf", dims, unit)
    assert (found["mm_per_unit"], found["sure"]) == (scale, sure), found


def test_the_numbers_of_an_equipment_table_are_not_dimensions() -> None:
    area = [596, 0, 1788, 841.9]
    path = str(file("cargado", "pdf"))
    found = answer({"path": path, "kind": "pdf", "area": area})["scale"]
    assert found is None or not found["sure"] or found["ratio"] == 50


@pytest.mark.parametrize("name", READABLE)
@pytest.mark.parametrize("kind", ["pdf", "dxf"])
def test_no_part_of_a_sheet_gives_a_wrong_scale_as_sure(name: str, kind: str) -> None:
    whole = read(name, kind)
    size = whole["trace"]
    w, h = size["width"] / 6, size["height"] / 6
    right = whole["scale"]["mm_per_unit"]
    for i in range(5):
        for j in range(5):
            area = [i * w, j * h, (i + 2) * w, (j + 2) * h]
            request = {"path": str(file(name, kind)), "kind": kind, "page": whole["page"]}
            found = answer(request | {"area": area})["scale"]
            if found and found["sure"]:
                assert found["mm_per_unit"] == pytest.approx(right, rel=0.01), area


def test_a_badly_encoded_letter_does_not_lose_the_plan(tmp_path: Path) -> None:
    path = tmp_path / "x.dxf"
    _room(path, (3200, 2400, 900), MM, layer="BANOX")
    path.write_bytes(path.read_bytes().replace(b"BANOX", b"BA\xd1OS"))
    code, out = _run({"path": str(path), "kind": "dxf"})
    assert code == 0 and out["status"] == "ready"


def test_a_scan_with_more_than_eight_bits_keeps_its_greys(tmp_path: Path) -> None:
    deep = Image.frombytes(
        "I;16", (256, 40), b"".join((x * 257).to_bytes(2, "little") for x in range(256)) * 40
    )
    path = tmp_path / "x.tiff"
    deep.save(path)
    with Image.open(io.BytesIO(base64.b64decode(to_jpeg(path)["jpeg"]))) as image:
        greys = [image.convert("L").getpixel((x, 20)) for x in (5, 128, 250)]
    assert greys == pytest.approx([5, 128, 250], abs=6)


def test_cancelling_stops_the_reader_too(tmp_path: Path) -> None:
    path = tmp_path / "x.fifo"
    os.mkfifo(path)  # se queda esperando: nadie escribe en él
    asked = json.dumps({"path": str(path), "kind": "pdf"}).encode()
    command = [sys.executable, "-I", "-m", "cad_worker.plan_import"]
    outer = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    assert outer.stdin is not None
    outer.stdin.write(asked)
    outer.stdin.close()

    def children() -> list[int]:
        found = subprocess.run(["ps", "-eo", "pid,ppid"], capture_output=True, text=True).stdout
        rows = [line.split() for line in found.splitlines()[1:]]
        return [int(pid) for pid, parent in rows if int(parent) == outer.pid]

    until = time.monotonic() + 20
    while not (inner := children()) and time.monotonic() < until:
        time.sleep(0.05)
    assert inner
    outer.terminate()
    assert outer.wait(10) == 143
    for pid in inner:
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)
