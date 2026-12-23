"""Las muestras son archivos válidos y dibujan exactamente lo que dice su verdad.

Se releen con otro lector (ezdxf y PDFium), nunca con el código que las escribió."""

from __future__ import annotations

import ctypes
import functools
import io
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import ezdxf
import numpy as np
import numpy.typing as npt
import pypdfium2 as pdfium
import pypdfium2.raw as raw
import pytest
from ezdxf.disassemble import recursive_decompose
from shapely import contains_xy
from shapely.geometry import Polygon

from tests.cad_samples import SAMPLES, Sample
from tests.cad_samples.draw import union, wall_quad
from tests.cad_samples.spec import Pt

Segment = tuple[Pt, Pt]
VECTOR = [s for s in SAMPLES if s.pdf_content == "vector"]
NAMES = {s.name: s for s in SAMPLES}

all_samples = pytest.mark.parametrize("sample", SAMPLES, ids=lambda s: s.name)
vector_samples = pytest.mark.parametrize("sample", VECTOR, ids=lambda s: s.name)


@dataclass
class ReadPdf:
    pages: int
    sizes: list[tuple[float, float]]
    segments: list[Segment] = field(default_factory=list)  # planta, en mm del plano
    paths: list[int] = field(default_factory=list)  # por página
    images: list[int] = field(default_factory=list)
    text: str = ""
    notes: list[str] = field(default_factory=list)


@functools.cache
def pdf_bytes(name: str, folder: Path) -> bytes:
    return NAMES[name].write_pdf(folder / f"{name}.pdf").read_bytes()


@functools.cache
def read_dxf(name: str, folder: Path) -> Any:
    return ezdxf.readfile(NAMES[name].write_dxf(folder / f"{name}.dxf"))  # type: ignore[attr-defined]


@functools.cache
def read_pdf(name: str, folder: Path) -> ReadPdf:
    sample = NAMES[name]
    pdf = pdfium.PdfDocument(pdf_bytes(name, folder))
    out = ReadPdf(len(pdf), [])
    for index, page in enumerate(pdf):
        width, height = page.get_size()
        out.sizes.append((width, height))
        objects = list(page.get_objects())
        out.paths.append(sum(o.type == raw.FPDF_PAGEOBJ_PATH for o in objects))
        out.images.append(sum(o.type == raw.FPDF_PAGEOBJ_IMAGE for o in objects))
        if index != sample.plan_page:
            continue
        out.text = page.get_textpage().get_text_range()
        out.notes = _notes(page)
        rotated = page.get_rotation() == 90
        for obj in objects:
            if obj.type != raw.FPDF_PAGEOBJ_PATH:
                continue
            for a, b in _path_segments(obj):
                ends = [(y, x) if rotated else (x, height - y) for x, y in (a, b)]
                p, q = (sample.pdf_placement.invert(e) for e in ends)
                out.segments.append((p, q))
    pdf.close()
    return out


def _notes(page: Any) -> list[str]:
    out: list[str] = []
    for i in range(raw.FPDFPage_GetAnnotCount(page)):
        annot = raw.FPDFPage_GetAnnot(page, i)
        size = raw.FPDFAnnot_GetStringValue(annot, b"Contents", None, 0)
        buffer = ctypes.create_string_buffer(size)
        raw.FPDFAnnot_GetStringValue(
            annot, b"Contents", ctypes.cast(buffer, ctypes.POINTER(raw.FPDF_WCHAR)), size
        )
        out.append(buffer.raw.decode("utf-16-le").rstrip("\0"))
        raw.FPDFPage_CloseAnnot(annot)
    return out


def _path_segments(obj: Any) -> list[Segment]:
    matrix = obj.get_matrix()
    out: list[Segment] = []
    start = last = (0.0, 0.0)
    controls: list[Pt] = []
    for i in range(raw.FPDFPath_CountSegments(obj)):
        seg = raw.FPDFPath_GetPathSegment(obj, i)
        x, y = ctypes.c_float(), ctypes.c_float()
        raw.FPDFPathSegment_GetPoint(seg, x, y)
        point = matrix.on_point(x.value, y.value)
        kind = raw.FPDFPathSegment_GetType(seg)
        if kind == raw.FPDF_SEGMENT_BEZIERTO:
            controls.append(point)
            if len(controls) < 3:
                continue
            curve = _curve(last, controls)
            out += zip([last, *curve], curve, strict=False)
            controls = []
        elif kind == raw.FPDF_SEGMENT_MOVETO:
            start = point
        else:
            out.append((last, point))
        last = point
        if raw.FPDFPathSegment_GetClose(seg):
            out.append((last, start))
    return out


def _curve(p: Pt, controls: list[Pt], steps: int = 16) -> list[Pt]:
    q, r, s = controls
    out: list[Pt] = []
    for i in range(1, steps + 1):
        t = i / steps
        k = ((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t**3)
        x, y = (sum(w * v[axis] for w, v in zip(k, (p, q, r, s), strict=True)) for axis in (0, 1))
        out.append((x, y))
    return out


def dxf_segments(sample: Sample, doc: Any) -> list[Segment]:
    """Todo lo visible menos cotas y achurados, con los bloques abiertos, en mm del plano."""
    out: list[Segment] = []
    entities: list[Any] = [e for e in doc.modelspace() if e.dxftype() not in ("DIMENSION", "HATCH")]
    e: Any
    for e in recursive_decompose(entities):
        layer = doc.layers.get(e.dxf.layer)
        if layer.is_off() or layer.is_frozen():
            continue
        kind = e.dxftype()
        if kind == "LINE":
            points = [e.dxf.start, e.dxf.end]
        elif kind == "LWPOLYLINE":
            points = list(e.vertices())
            points += points[:1] if e.closed else []
        elif kind in ("ARC", "CIRCLE"):
            points = list(e.flattening(0.001 * max(e.dxf.radius, 1e-6)))
        else:
            continue
        mm = [sample.dxf_placement.invert((p[0], p[1])) for p in points]
        out += zip(mm, mm[1:], strict=False)
    return out


def distances(points: list[Pt], segments: list[Segment]) -> npt.NDArray[np.float64]:
    """Distancia de cada punto al trazo más cercano."""
    p = np.asarray(points, dtype=np.float64)[:, None, :]
    s = np.asarray(segments, dtype=np.float64)
    a, d = s[:, 0], s[:, 1] - s[:, 0]
    size = np.maximum((d**2).sum(1), 1e-12)
    t = np.clip(((p - a) * d).sum(2) / size, 0, 1)
    nearest = np.sqrt((((a + t[..., None] * d) - p) ** 2).sum(2)).min(1)
    return np.asarray(nearest, dtype=np.float64)


def expected_points(sample: Sample) -> dict[str, list[Pt]]:
    """Puntos por donde tiene que pasar una línea, según la verdad."""
    truth = sample.truth
    out: dict[str, list[Pt]] = {}
    for wall in truth.walls:
        others = union([Polygon(wall_quad(w, truth.walls)) for w in truth.walls if w is not wall])
        others = union([others, *(_box(c.x, c.y, c.width, c.depth) for c in truth.columns)])
        near = others.buffer(2)
        gaps = [
            (o.offset, o.offset + o.width)
            for o in truth.openings
            if o.wall == wall.id and o.window != "in_wall"
        ]
        points: list[Pt] = []
        for along in np.arange(30.0, wall.length, 70.0):
            if any(a - 1 < along < b + 1 for a, b in gaps):
                continue
            for side in (1, -1):
                x, y = wall.at(float(along), side * wall.thickness / 2)
                if not contains_xy(near, x, y):
                    points.append((x, y))
        assert points
        out[wall.id] = points
    for o in truth.openings:
        out[o.id] = [o.start, o.end]
        assert math.dist(o.start, o.end) == pytest.approx(o.width)
    for e in truth.equipment:
        if e.symbol == "round_table":
            out[e.id] = [(e.x + e.width / 2 - 350, e.y)]
        elif e.symbol != "toilet":
            out[e.id] = e.corners()
    for c in truth.columns:
        out[c.id] = list(_box(c.x, c.y, c.width, c.depth).exterior.coords)
    return out


def _box(x: float, y: float, w: float, d: float) -> Polygon:
    x0, y0, x1, y1 = x - w / 2, y - d / 2, x + w / 2, y + d / 2
    return Polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def assert_drawn(sample: Sample, segments: list[Segment], tolerance: float) -> None:
    for item, points in expected_points(sample).items():
        worst = float(distances(points, segments).max())
        assert worst <= tolerance, f"{sample.name}: {item} quedó a {worst:.1f} mm de su lugar"


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("cad_samples")


@all_samples
def test_dxf_is_valid(sample: Sample, folder: Path) -> None:
    doc = read_dxf(sample.name, folder)
    auditor = doc.audit()
    assert not auditor.errors
    assert not auditor.fixes
    assert doc.header["$INSUNITS"] == sample.dxf_insunits
    assert len(doc.modelspace().query("DIMENSION")) >= len(sample.truth.dimensions)


@all_samples
def test_dxf_draws_the_truth(sample: Sample, folder: Path) -> None:
    doc = read_dxf(sample.name, folder)
    assert_drawn(sample, dxf_segments(sample, doc), 0.1)


@all_samples
def test_dxf_dimensions_measure_what_they_say(sample: Sample, folder: Path) -> None:
    doc = read_dxf(sample.name, folder)
    found: list[tuple[str, int]] = []
    for dim in doc.modelspace().query("DIMENSION"):
        shown = next(e for e in dim.get_geometry_block() if e.dxftype() == "MTEXT")
        mm = dim.get_measurement() * sample.dxf_placement.mm_per_unit
        found.append((shown.plain_text(), round(mm)))
    for d in sample.truth.dimensions:
        assert (d.text, round(d.measured)) in found


@all_samples
def test_dimensions_touch_the_drawing(sample: Sample, folder: Path) -> None:
    """Una cota que no parte de una línea del dibujo está mal puesta."""
    segments = dxf_segments(sample, read_dxf(sample.name, folder))
    points = [p for d in sample.truth.dimensions for p in (d.a, d.b)]
    assert float(distances(points, segments).max()) <= 0.5


@all_samples
def test_equipment_is_named_in_the_dxf(sample: Sample, folder: Path) -> None:
    doc = read_dxf(sample.name, folder)
    inserted = {e.dxf.name for e in doc.modelspace().query("INSERT")}
    assert {e.block for e in sample.truth.equipment if e.block} <= inserted


@all_samples
def test_pdf_pages(sample: Sample, folder: Path) -> None:
    pdf = read_pdf(sample.name, folder)
    assert pdf.pages == sample.pages
    width, height = pdf.sizes[sample.plan_page]
    paper = sample.plan.paper
    inch = 72 / 25.4 / sample.pdf.reduce
    assert (width, height) == pytest.approx((paper[0] * inch, paper[1] * inch), abs=0.01)
    if sample.pdf_content == "scan":
        assert pdf.paths == [0]
        assert pdf.images == [1]
        assert not pdf.text.strip()
    else:
        assert pdf.paths[sample.plan_page] > 100
        assert sum(pdf.images) == 0


@vector_samples
def test_pdf_draws_the_truth(sample: Sample, folder: Path) -> None:
    # Las coordenadas son enteros del trazador: el error posible es de una unidad en diagonal.
    step = sample.pdf_placement.mm_per_unit * (sample.pdf.unit if sample.pdf.unit < 1 else 0.01)
    assert_drawn(sample, read_pdf(sample.name, folder).segments, step + 0.05)


@vector_samples
def test_pdf_text(sample: Sample, folder: Path) -> None:
    pdf = read_pdf(sample.name, folder)
    truth = sample.truth
    words = [d.text for d in truth.dimensions] + [r.name for r in truth.rooms]
    words += [line for e in truth.equipment for line in e.pdf_clue.split("\n") if line]
    if sample.pdf.text == "strokes":
        assert not pdf.text.strip()
        assert not pdf.notes
        assert not sample.pdf_has_text
    elif sample.pdf.text == "shx":
        assert not pdf.text.strip()
        assert set(words) <= set(pdf.notes)
    else:
        missing = [w for w in words if w not in pdf.text]
        assert not missing


@all_samples
def test_same_bytes_every_time(sample: Sample, folder: Path) -> None:
    again = sample.write_pdf(folder / "again.pdf").read_bytes()
    assert again == pdf_bytes(sample.name, folder)
    read_dxf(sample.name, folder)
    first = (folder / f"{sample.name}.dxf").read_bytes()
    assert sample.write_dxf(folder / "again.dxf").read_bytes() == first


@all_samples
def test_truth_is_a_possible_kitchen(sample: Sample) -> None:
    """Los vanos caben en su muro y ningún equipo atraviesa un muro ni pisa a otro."""
    truth = sample.truth
    for o in truth.openings:
        assert 0 < o.offset and o.offset + o.width < truth.wall(o.wall).length
    walls = union([Polygon(wall_quad(w, truth.walls)) for w in truth.walls])
    floor = [e for e in truth.equipment if e.symbol != "hood"]  # la campana va arriba
    shapes = [Polygon(e.corners()) for e in floor]
    for i, (e, shape) in enumerate(zip(floor, shapes, strict=True)):
        assert shape.intersection(walls).area < 2000, f"{e.id} {e.name} atraviesa un muro"
        for other, taken in zip(floor[i + 1 :], shapes[i + 1 :], strict=True):
            assert shape.intersection(taken).area < 2000, f"{e.id} pisa a {other.id}"


def test_truth_json(tmp_path: Path) -> None:
    import json

    for sample in SAMPLES:
        data = json.loads(sample.write_truth(tmp_path / "t.json").read_text("utf-8"))
        assert data["truth"]["walls"]
        assert data["pdf"]["real_ratio"] == sample.real_ratio


def test_the_set_covers_the_hard_cases() -> None:
    by = NAMES
    assert len(by["cargado"].truth.equipment) > 30
    assert not all(d.ok for d in by["cargado"].truth.dimensions)
    assert by["reducido"].real_ratio != by["reducido"].printed_ratio
    assert {s.dxf_unit for s in SAMPLES} == {"mm", "cm", "m"}
    assert (by["recintos"].dxf_unit, by["recintos"].dxf_insunits) == ("m", 1)
    assert {s.printed_ratio for s in SAMPLES} == {25, 50, 75, 100}
    assert {o.leaf for s in SAMPLES for o in s.truth.openings if o.type == "door"} == {
        "single",
        "double",
        "swing",
    }
    assert {o.type for s in SAMPLES for o in s.truth.openings} == {"door", "window", "pass"}


def test_scan_is_a_picture_of_the_plan(folder: Path) -> None:
    page = pdfium.PdfDocument(io.BytesIO(pdf_bytes("escaneado", folder)))[0]
    pixels = np.asarray(page.render(scale=0.5, grayscale=True).to_pil())
    assert 0.001 < float((pixels < 160).mean()) < 0.2
