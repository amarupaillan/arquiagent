"""PDF sintéticos con verdad conocida. Son planos de prueba construidos aquí, NO planos reales:
sirven para probar la lógica, no para afirmar precisión sobre planos de clientes (D32).

Convención: las medidas del plano están en mm con Y hacia abajo (como plan-core, D31). El PDF
se escribe con Y hacia arriba, como manda la especificación de PDF: aquí se invierte, así que
un error de orientación en el importador hace fallar las pruebas.

Escritor mínimo sin dependencias: solo trazos, arcos de Bézier, texto en Helvetica y una imagen
RGB sin comprimir. No es un generador general de PDF."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path

PT_PER_MM_PAPER = 72.0 / 25.4


@dataclass(frozen=True)
class TruthWall:
    x0: float
    y0: float
    x1: float
    y1: float
    thickness: float


@dataclass
class Plan:
    walls: list[TruthWall] = field(default_factory=list)
    doors: list[tuple[float, float, float, float]] = field(default_factory=list)  # bbox mm
    dims: list[tuple[str, float, float, float]] = field(default_factory=list)  # (texto, x0, x1, y)
    denominator: float = 50.0

    @property
    def mm_per_pt(self) -> float:
        return self.denominator / PT_PER_MM_PAPER


def _pt(mm: float, plan: Plan) -> float:
    return mm / plan.mm_per_pt


class _Canvas:
    """Acumula operadores de contenido. Entrada en pt con Y hacia abajo; sale en Y hacia arriba."""

    def __init__(self, height_pt: float) -> None:
        self.height_pt = height_pt
        self.ops: list[str] = ["0.5 w"]

    def _y(self, y_down_pt: float) -> float:
        return self.height_pt - y_down_pt

    def line(self, x1: float, y1: float, x2: float, y2: float) -> None:
        self.ops.append(f"{x1:.4f} {self._y(y1):.4f} m {x2:.4f} {self._y(y2):.4f} l S")

    def bezier(
        self,
        p1: tuple[float, float],
        p2: tuple[float, float],
        p3: tuple[float, float],
        p4: tuple[float, float],
    ) -> None:
        pts = " ".join(f"{x:.4f} {self._y(y):.4f}" for x, y in (p2, p3, p4))
        self.ops.append(f"{p1[0]:.4f} {self._y(p1[1]):.4f} m {pts} c S")

    def text(self, x: float, y_down_baseline: float, text: str) -> None:
        self.ops.append(f"BT /F1 8 Tf {x:.4f} {self._y(y_down_baseline):.4f} Td ({text}) Tj ET")

    def image(self, x: float, y_down: float, width: float, height: float) -> None:
        self.ops.append(
            f"q {width:.4f} 0 0 {height:.4f} {x:.4f} {self._y(y_down + height):.4f} cm /Im1 Do Q"
        )

    def content(self) -> bytes:
        return "\n".join(self.ops).encode("ascii")


def _pdf_bytes(
    content: bytes,
    width_pt: float,
    height_pt: float,
    image: tuple[int, int, bytes] | None = None,
) -> bytes:
    resources = "/Font << /F1 5 0 R >>"
    if image is not None:
        resources += " /XObject << /Im1 6 0 R >>"
    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width_pt:.4f} {height_pt:.4f}] "
            f"/Contents 4 0 R /Resources << {resources} >> >>"
        ).encode("ascii"),
        f"<< /Length {len(content)} >>\nstream\n".encode("ascii") + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    if image is not None:
        w, h, data = image
        objects.append(
            f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB "
            f"/BitsPerComponent 8 /Length {len(data)} >>\nstream\n".encode("ascii")
            + data
            + b"\nendstream"
        )
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode("ascii") + body + b"\nendobj\n"
    xref_at = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii")
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode("ascii")
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n"
    ).encode("ascii")
    return bytes(out)


def _draw_wall(canvas: _Canvas, wall: TruthWall, plan: Plan) -> None:
    ln = math.hypot(wall.x1 - wall.x0, wall.y1 - wall.y0)
    ux, uy = (wall.x1 - wall.x0) / ln, (wall.y1 - wall.y0) / ln
    nx, ny = -uy, ux
    half = wall.thickness / 2
    for sign in (-1, 1):
        ax = wall.x0 + nx * sign * half
        ay = wall.y0 + ny * sign * half
        bx = wall.x1 + nx * sign * half
        by = wall.y1 + ny * sign * half
        canvas.line(_pt(ax, plan), _pt(ay, plan), _pt(bx, plan), _pt(by, plan))
    # Las paredes sin hueco se cierran con tapas en los extremos.
    for px, py in ((wall.x0, wall.y0), (wall.x1, wall.y1)):
        ax = px + nx * half
        ay = py + ny * half
        bx = px - nx * half
        by = py - ny * half
        canvas.line(_pt(ax, plan), _pt(ay, plan), _pt(bx, plan), _pt(by, plan))


def _draw_arc(canvas: _Canvas, bbox: tuple[float, float, float, float], plan: Plan) -> None:
    """Cuarto de círculo dentro del bbox (mm): el arco de apertura de una puerta."""
    x0, y0, x1, y1 = bbox
    cx, cy = x0, y1
    r = x1 - x0
    # Bézier cúbica del cuarto de círculo de (cx, cy-r) a (cx+r, cy).
    k = 0.5523 * r
    canvas.bezier(
        (_pt(cx, plan), _pt(cy - r, plan)),
        (_pt(cx + k, plan), _pt(cy - r, plan)),
        (_pt(cx + r, plan), _pt(cy - k, plan)),
        (_pt(cx + r, plan), _pt(cy, plan)),
    )


def write_vector_pdf(
    path: Path, plan: Plan, *, page_mm: tuple[float, float] = (9000, 7000), with_dims: bool = True
) -> Path:
    width_pt = _pt(page_mm[0], plan)
    height_pt = _pt(page_mm[1], plan)
    canvas = _Canvas(height_pt)
    for wall in plan.walls:
        _draw_wall(canvas, wall, plan)
    for bbox in plan.doors:
        _draw_arc(canvas, bbox, plan)
    if with_dims:
        for text, x0, x1, y in plan.dims:
            canvas.line(_pt(x0, plan), _pt(y, plan), _pt(x1, plan), _pt(y, plan))
            mid = (x0 + x1) / 2
            canvas.text(_pt(mid, plan) - 6, _pt(y, plan) - 2, text)
    path.write_bytes(_pdf_bytes(canvas.content(), width_pt, height_pt))
    return path


def write_lines_pdf(
    path: Path,
    lines_pt: list[tuple[float, float, float, float]],
    *,
    width_pt: float = 600.0,
    height_pt: float = 400.0,
) -> Path:
    """Trazos sueltos `(x0, y0, x1, y1)` en pt con Y hacia abajo, en ese sentido de dibujo."""
    canvas = _Canvas(height_pt)
    for x0, y0, x1, y1 in lines_pt:
        canvas.line(x0, y0, x1, y1)
    path.write_bytes(_pdf_bytes(canvas.content(), width_pt, height_pt))
    return path


def write_blank_pdf(path: Path, *, width_pt: float = 600.0, height_pt: float = 400.0) -> Path:
    """Página sin contenido: ni trazos ni imagen."""
    path.write_bytes(_pdf_bytes(b"", width_pt, height_pt))
    return path


def write_content_pdf(
    path: Path, content: bytes, *, width_pt: float = 600.0, height_pt: float = 400.0
) -> Path:
    """Página con un flujo de contenido escrito tal cual (operadores PDF, válidos o no)."""
    path.write_bytes(_pdf_bytes(content, width_pt, height_pt))
    return path


def write_scan_pdf(path: Path, *, width_pt: float = 600.0, height_pt: float = 400.0) -> Path:
    """PDF sin vectores: una imagen raster ocupa toda la página."""
    w, h = 300, 200
    data = bytes([240]) * (w * h * 3)
    canvas = _Canvas(height_pt)
    canvas.image(0.0, 0.0, width_pt, height_pt)
    path.write_bytes(_pdf_bytes(canvas.content(), width_pt, height_pt, image=(w, h, data)))
    return path


ORIGIN_MM = 1500.0  # desplazamiento para que todo caiga dentro de la página


def kitchen_plan(
    denominator: float = 50.0,
    door_radius: float = 300.0,
    walls: list[TruthWall] | None = None,
    furniture: list[TruthWall] | None = None,
) -> tuple[Plan, list[TruthWall]]:
    """Caja de 6000 × 4000 mm con muros de 150 mm, un hueco de puerta de 900 mm (2000–2900) en el
    muro superior y un tabique de 100 mm en x = 3000. Cotas de 6000, 3000 y 900 mm.

    `door_radius`: ancho del arco de apertura (mm); en el plano real la hoja abre con radio ≈ hueco.
    `walls`: muros reales adicionales (van a la verdad). `furniture`: objetos que parecen muros
    (mostradores, estantes) y NO deben proponerse como muro.

    Devuelve el plano dibujado y la verdad lógica (muro superior sin cortar, con un vano)."""
    o = ORIGIN_MM

    def w(x0: float, y0: float, x1: float, y1: float, t: float) -> TruthWall:
        return TruthWall(x0 + o, y0 + o, x1 + o, y1 + o, t)

    truth = [
        w(0, 0, 6000, 0, 150),
        w(6000, 0, 6000, 4000, 150),
        w(6000, 4000, 0, 4000, 150),
        w(0, 4000, 0, 0, 150),
        w(3000, 0, 3000, 4000, 100),
    ]
    plan = Plan(denominator=denominator)
    plan.walls = [
        w(0, 0, 2000, 0, 150),  # muro superior, tramo izquierdo
        w(2900, 0, 6000, 0, 150),  # tramo derecho (hueco de puerta entre medio)
        *truth[1:],
        *(walls or []),
        *(furniture or []),
    ]
    truth = [*truth, *(walls or [])]
    plan.doors = [(2000 + o, -door_radius + o, 2000 + door_radius + o, o)]
    plan.dims = [
        ("6000", o, 6000 + o, 4600 + o),
        ("3000", o, 3000 + o, -600 + o),
        ("900", 2000 + o, 2900 + o, -1100 + o),
    ]
    return plan, truth
