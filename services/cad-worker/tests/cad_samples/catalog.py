"""Las muestras: cada función arma un plano verdadero y lo dibuja con las costumbres de una oficina.

Qué cubre cada una está en su docstring. Los nombres, direcciones y proyectos son inventados."""

from __future__ import annotations

import functools
import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from tests.cad_samples import to_dxf, to_pdf
from tests.cad_samples.draw import Drafter, Drawing, Style, Text, rect
from tests.cad_samples.spec import Column, Decoy, Equipment, Placement, Room, Truth
from tests.cad_samples.to_dxf import LAYERS_AIA, LAYERS_ES, DxfStyle
from tests.cad_samples.to_pdf import PdfStyle

A1, A2, A3 = (841.0, 594.0), (594.0, 420.0), (420.0, 297.0)


@dataclass(frozen=True)
class Built:
    truth: Truth
    sheets: list[Drawing]  # páginas del PDF
    plan_page: int = 0  # cuál trae la planta
    dxf_sheets: tuple[int, ...] = (0,)  # cuáles van al espacio modelo


@dataclass(frozen=True)
class Sample:
    name: str
    about: str
    build: Callable[[], Built]
    pdf: PdfStyle
    dxf: DxfStyle
    # "vector" o "scan": un escaneo no trae líneas que leer.
    pdf_content: Literal["vector", "scan"] = "vector"

    @functools.cached_property
    def built(self) -> Built:
        return self.build()

    @property
    def truth(self) -> Truth:
        return self.built.truth

    @property
    def plan(self) -> Drawing:
        return self.built.sheets[self.built.plan_page]

    @property
    def pages(self) -> int:
        return len(self.built.sheets)

    @property
    def plan_page(self) -> int:
        return self.built.plan_page

    @property
    def printed_ratio(self) -> float:
        """El N del 1:N que dice la viñeta."""
        return self.plan.denominator

    @property
    def real_ratio(self) -> float:
        """El N del 1:N con que quedó en el papel. Distinto si se imprimió reducido."""
        return self.plan.denominator * self.pdf.reduce

    @property
    def pdf_has_text(self) -> bool:
        """¿Hay algún texto que se pueda leer sin reconocer letras?"""
        return not self.pdf.scan and self.pdf.text != "strokes"

    @property
    def pdf_placement(self) -> Placement:
        """Del plano en mm a puntos de la página tal como se ve, Y hacia abajo."""
        return to_pdf.placement(self.plan, self.pdf)

    @property
    def dxf_placement(self) -> Placement:
        return to_dxf.dxf_placement(self.dxf)

    @property
    def dxf_unit(self) -> str:
        """Unidad real del dibujo, diga lo que diga `$INSUNITS`."""
        return self.dxf.unit

    @property
    def dxf_insunits(self) -> int:
        return self.dxf.insunits

    def write_pdf(self, path: Path) -> Path:
        return to_pdf.write_pdf(path, self.built.sheets, self.pdf)

    def write_dxf(self, path: Path) -> Path:
        sheets = [self.built.sheets[i] for i in self.built.dxf_sheets]
        return to_dxf.write_dxf(path, sheets, self.dxf)

    def to_json(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "about": self.about,
            "pdf": {
                "pages": self.pages,
                "plan_page": self.plan_page,
                "content": self.pdf_content,
                "has_text": self.pdf_has_text,
                "printed_ratio": self.printed_ratio,
                "real_ratio": self.real_ratio,
                "mm_per_unit": self.pdf_placement.mm_per_unit,
                "origin": [self.pdf_placement.ox, self.pdf_placement.oy],
            },
            "dxf": {
                "unit": self.dxf_unit,
                "insunits": self.dxf_insunits,
                "mm_per_unit": self.dxf_placement.mm_per_unit,
                "origin": [self.dxf_placement.ox, self.dxf_placement.oy],
            },
            "truth": self.truth.to_json(),
        }

    def write_truth(self, path: Path) -> Path:
        path.write_text(json.dumps(self.to_json(), ensure_ascii=False, indent=2) + "\n", "utf-8")
        return path


def rectangle() -> Built:
    """Una sala de 6,00 × 4,00: puerta, ventana, bloques con nombre y cotas en metros con coma."""
    t = Truth()
    t.add_wall("M1", (75, 75), (6225, 75), 150)
    t.add_wall("M2", (6225, 75), (6225, 4225), 150)
    t.add_wall("M3", (6225, 4225), (75, 4225), 150)
    t.add_wall("M4", (75, 4225), (75, 75), 150)
    t.add_opening("M1", "window", 2075, 1500)
    t.add_opening("M3", "door", 975, 900, "single", "left", "end")
    t.equipment += [
        Equipment(
            "E1", "Cocina 6 quemadores", "range6", 750, 600, 1200, 900, block="COCINA_6Q",
            label="COCINA 6Q", shown_as="leader",
        ),
        Equipment(
            "E2", "Lavafondo 2 tazas", "sink2", 2850, 500, 1400, 700, block="LAVAFONDO_2T",
            label="LAVAFONDO 2T", shown_as="leader",
        ),
        Equipment(
            "E3", "Refrigerador 2 puertas", "fridge", 5800, 850, 1400, 700, 90, "REFRIG_2P",
            "REFRIG. 2P", "leader",
        ),
        Equipment(
            "E4", "Mesón de trabajo", "table", 2900, 2300, 1800, 700, block="MESON_180",
            label="MESÓN 1.80", shown_as="inside",
        ),
        Equipment(
            "E5", "Horno convector", "oven", 5700, 3650, 900, 800, 180, "HORNO_CONV",
        ),
    ]  # fmt: skip
    t.rooms.append(Room("COCINA", 1500, 2700))
    s = Style(outline="lines", dim_unit="m")
    d = Drafter(t, Drawing(50, A3, (95, 75), s))
    d.walls()
    d.equipment()
    eq = {e.id: e for e in t.equipment}
    d.leader(eq["E1"], (1100, 1550))
    d.leader(eq["E2"], (3300, 1250))
    d.leader(eq["E3"], (4950, 2000))
    d.rooms()
    # Afuera: los vanos primero, el total después. Adentro: las medidas libres.
    d.chain("x", (0, 2150, 3650, 6300), 0, -600)
    d.chain("x", (0, 6300), 0, -1100)
    d.chain("x", (0, 4350, 5250, 6300), 4300, 4900)
    d.chain("y", (0, 150, 4150, 4300), 0, -600)
    d.chain("y", (0, 4300), 0, -1100)
    d.chain("x", (150, 6150), 3120, 3120)
    d.north((370, 45))
    d.drawing_title("PLANTA COCINA", (158, 190), "ESC. 1:50")
    d.frame("CASINO LOS AROMOS", "PLANTA GENERAL", "1:50", "A-01")
    return Built(t, [d.dwg])


def l_kitchen() -> Built:
    """Cocina en L, muros en polilínea con ANSI31, puerta doble, ventanas de cuatro líneas."""
    t = Truth()
    t.add_wall("M1", (100, 100), (8100, 100), 200)
    t.add_wall("M2", (8100, 100), (8100, 3900), 200)
    t.add_wall("M3", (8100, 3900), (4300, 3900), 200)
    t.add_wall("M4", (4300, 3900), (4300, 7100), 200)
    t.add_wall("M5", (4300, 7100), (100, 7100), 200)
    t.add_wall("M6", (100, 7100), (100, 100), 200)
    t.add_opening("M2", "window", 1100, 1800, window="block4")
    t.add_opening("M6", "window", 4500, 1200, window="block4")
    t.add_opening("M5", "door", 1300, 1600, "double", "right")
    t.add_opening("M3", "door", 900, 800, "single", "right", "end")
    t.equipment += [
        Equipment("E1", "Cocina 4 quemadores", "range4", 700, 650, 800, 900,
                  label="COC.\n4Q", shown_as="inside"),
        Equipment("E2", "Freidora doble", "fryer", 1400, 650, 600, 900,
                  label="FREIDORA", shown_as="inside"),
        Equipment("E3", "Plancha churrasquera", "griddle", 2200, 650, 1000, 900,
                  label="PLANCHA", shown_as="inside"),
        Equipment("E4", "Mesón refrigerado", "table", 3700, 550, 1800, 700,
                  label="MESÓN REFRIGERADO", shown_as="inside"),
        Equipment("E5", "Lavadero 1 taza", "sink1", 5600, 550, 1200, 700,
                  label="LAVADERO", shown_as="inside"),
        Equipment("E6", "Congelador", "fridge", 7600, 3150, 800, 1200, 0,
                  label="CONGELADOR", shown_as="inside"),
        Equipment("E7", "Mesa de trabajo", "plain", 2200, 3400, 2000, 900,
                  label="MESA DE TRABAJO", shown_as="inside"),
        Equipment("E8", "Lavavajillas", "dishwasher", 3850, 5200, 700, 700, 90,
                  label="LAVAV.", shown_as="inside"),
        Equipment("E9", "Estantería", "shelf", 425, 5200, 1600, 450, 270,
                  label="ESTANTERÍA", shown_as="inside"),
    ]  # fmt: skip
    t.rooms.append(Room("COCINA CALIENTE", 2300, 2000))
    t.rooms.append(Room("PREPARACIÓN", 5700, 2300))
    s = Style(outline="polylines", fill="ansi31", dim_unit="cm", dim_split=True, dim_arrow=True)
    d = Drafter(t, Drawing(75, A3, (80, 55), s))
    d.walls()
    d.equipment()
    d.rooms()
    d.chain("x", (0, 4400, 8200), 0, -900)
    d.chain("x", (0, 8200), 0, -1600)
    d.chain("y", (0, 200, 1200, 3000, 4000), 8200, 8900)
    d.chain("y", (0, 4000), 8200, 9700)
    d.dim((8200, 4000), (4400, 7200), (9700, 4000), "y")
    d.chain("y", (0, 1400, 2600, 7200), 0, -900)
    d.chain("y", (0, 7200), 0, -1600)
    d.chain("x", (0, 1400, 3000, 4400), 7200, 7900)
    d.chain("x", (200, 4200), 4300, 4300)
    d.north((385, 40))
    d.drawing_title("PLANTA DE COCINA", (140, 180), "ESC. 1:75")
    d.frame("RESTAURANT EL PEUMO", "PLANTA EQUIPAMIENTO", "1:75", "L-02")
    return Built(t, [d.dwg])


def rooms_kitchen() -> Built:
    """Cuatro recintos: muros de 200 y 150 y tabiques de 100 con relleno sólido, vaivén, paso,
    puertas simples y equipos numerados con nómina."""
    t = Truth()
    t.add_wall("M1", (100, 100), (10100, 100), 200)
    t.add_wall("M2", (10100, 100), (10100, 7100), 200)
    t.add_wall("M3", (10100, 7100), (100, 7100), 200)
    t.add_wall("M4", (100, 7100), (100, 100), 200)
    t.add_wall("M5", (6775, 100), (6775, 7100), 150)
    t.add_wall("T1", (6775, 2650), (10100, 2650), 100)
    t.add_wall("T2", (6775, 4850), (10100, 4850), 100)
    t.add_opening("M5", "door", 700, 900, "single", "right", "start")
    t.add_opening("M5", "pass", 3000, 1200)
    t.add_opening("M5", "door", 5400, 800, "single", "right", "start")
    t.add_opening("M3", "door", 6000, 1000, "swing")
    t.add_opening("M1", "window", 1100, 2000)
    t.add_opening("M1", "window", 7500, 800)
    t.add_opening("M4", "window", 3600, 1500)
    tagged: list[tuple[str, str, str, float, float, float, float, float]] = [
        ("E-01", "Cocina 6 quemadores", "range6", 4900, 700, 1200, 900, 0),
        ("E-02", "Horno convector", "oven", 5950, 650, 800, 800, 0),
        ("E-03", "Freidora doble", "fryer", 3950, 700, 600, 900, 0),
        ("E-04", "Mesón de trabajo", "table", 3200, 3300, 2400, 800, 0),
        ("E-04", "Mesón de trabajo", "table", 3200, 4500, 2400, 800, 180),
        ("E-05", "Refrigerador 2 puertas", "fridge", 600, 1000, 1400, 750, 270),
        ("E-06", "Mesón refrigerado", "table", 2000, 6625, 1800, 700, 180),
        ("E-07", "Lavafondo 3 tazas", "sink3", 9625, 3750, 1900, 700, 90),
        ("E-08", "Lavavajillas", "dishwasher", 7250, 3150, 700, 700, 270),
        ("E-09", "Estantería", "shelf", 9750, 1400, 1800, 450, 90),
        ("E-09", "Estantería", "shelf", 8900, 2375, 1200, 450, 180),
        ("E-10", "Lavamanos", "basin", 9750, 5300, 500, 450, 90),
    ]
    names = {"range6": "COCINA_6Q", "oven": "HORNO", "fryer": "FREIDORA", "sink3": "LAVAFONDO_3T"}
    for i, (tag, name, symbol, x, y, w, dp, turn) in enumerate(tagged, start=1):
        size = f"{w / 10:.0f}x{dp / 10:.0f}"
        block = names.get(symbol, f"EQ_{tag[2:]}_{size}")
        t.equipment.append(
            Equipment(f"E{i}", name, symbol, x, y, w, dp, turn, block, "", "tag", tag)
        )
    t.equipment.append(
        Equipment("E13", "Inodoro", "toilet", 9650, 6550, 400, 650, 90, "WC", "", "none")
    )
    t.rooms += [
        Room("COCINA", 1800, 5600),
        Room("BODEGA", 7900, 1300),
        Room("LAVADO", 8250, 4300),
        Room("BAÑO", 8300, 5900),
    ]
    s = Style(fill="solid", joined=False, dim_unit="m", corner_blocks=True)
    d = Drafter(t, Drawing(50, A2, (90, 90), s))
    d.walls()
    d.equipment()
    d.rooms()
    d.chain("x", (0, 1200, 3200, 6700, 6850, 7600, 8400, 10200), 0, -700)
    d.chain("x", (0, 10200), 0, -1300)
    d.chain("y", (0, 200, 2600, 2700, 4800, 4900, 7000, 7200), 10200, 10900)
    d.chain("y", (0, 7200), 10200, 11500)
    d.chain("y", (0, 2000, 3500, 7200), 0, -700)
    d.chain("x", (0, 3100, 4100, 10200), 7200, 7900)
    d.chain("x", (200, 6700), 2300, 2300)
    d.chain("x", (6850, 10000), 5050, 5050)
    d.north((560, 45))
    d.schedule((400, 90))
    d.drawing_title("PLANTA DE EQUIPAMIENTO", (192, 270), "ESC. 1:50")
    d.frame("HOTEL LAS CAMELIAS", "COCINA CENTRAL", "1:50", "EQ-01")
    return Built(t, [d.dwg])


def slanted_kitchen() -> Built:
    """Cocina chica con un muro inclinado, un pilar y ventanas dibujadas sin cortar el muro."""
    t = Truth()
    t.add_wall("M1", (75, 75), (5075, 75), 150)
    t.add_wall("M2", (5075, 75), (5075, 2075), 150)
    t.add_wall("M3", (5075, 2075), (3575, 4075), 150)
    t.add_wall("M4", (3575, 4075), (75, 4075), 150)
    t.add_wall("M5", (75, 4075), (75, 75), 150)
    t.add_opening("M1", "window", 1425, 1400, window="in_wall")
    t.add_opening("M3", "window", 650, 1200, window="in_wall")
    t.add_opening("M4", "door", 2425, 850, "single", "right", "end")
    t.columns.append(Column("C1", 2700, 2250, 300, 300))
    slope = t.wall("M3")
    x, y = slope.at(1250, 75 + 300)
    t.equipment += [
        Equipment("E1", "Cocina 4 quemadores", "range4", 600, 650, 800, 900, block="C4Q",
                  label="COCINA 4 QUEM.", shown_as="leader"),
        Equipment("E2", "Lavafondo 1 taza", "sink1", 2200, 500, 1100, 700, block="LAVAFONDO_1T",
                  label="LAVAFONDO", shown_as="leader"),
        Equipment("E3", "Mesón de apoyo", "table", x, y, 1300, 600, 180 - 53.130102,
                  block="MESON_130", label="MESÓN DE APOYO", shown_as="leader"),
        Equipment("E4", "Visicooler", "fridge", 4600, 650, 700, 750, 90, block="VISICOOLER",
                  label="VISICOOLER", shown_as="inside"),
        Equipment("E5", "Horno pizzero", "oven", 600, 3500, 950, 900, 270, block="HORNO_PIZZA",
                  label="HORNO\nPIZZERO", shown_as="leader"),
    ]  # fmt: skip
    t.rooms.append(Room("COCINETA", 1900, 2700))
    s = Style(outline="lines", dim_unit="mm")
    d = Drafter(t, Drawing(25, A2, (110, 90), s))
    d.walls()
    d.columns()
    d.equipment()
    eq = {e.id: e for e in t.equipment}
    d.leader(eq["E1"], (850, 1500))
    d.leader(eq["E2"], (2450, 1150))
    d.leader(eq["E3"], (3100, 3500))
    d.leader(eq["E5"], (1300, 3350))
    d.rooms()
    d.chain("x", (0, 1500, 2900, 5150), 0, -350)
    d.chain("x", (0, 5150), 0, -650)
    d.chain("y", (0, 150, 4000, 4150), 0, -350)
    d.chain("y", (0, 4150), 0, -650)
    d.chain("x", (0, 300, 1150), 4150, 4500)
    d.chain("x", (150, 2550, 2850), 2100, 1900)
    d.dim((2850, 2100), (5000, 1950), (2850, 1900), "x")
    out = -75.0
    d.dim(slope.at(650, out), slope.at(1850, out), slope.at(0, out - 350), "aligned")
    d.drawing_title("PLANTA COCINETA", (210, 285), "ESC. 1:25")
    d.north((560, 45))
    d.frame("CAFETERÍA EL MAITÉN", "PLANTA DE ARQUITECTURA", "1:25", "03")
    return Built(t, [d.dwg])


def reduced_kitchen() -> Built:
    """Cocina y bodega con ejes, georreferenciada en el DXF e impresa "ajustada a la hoja"."""
    t = Truth()
    t.add_wall("M1", (100, 100), (8600, 100), 200)
    t.add_wall("M2", (8600, 100), (8600, 5600), 200)
    t.add_wall("M3", (8600, 5600), (100, 5600), 200)
    t.add_wall("M4", (100, 5600), (100, 100), 200)
    t.add_wall("M5", (5875, 100), (5875, 5600), 150)
    t.add_opening("M1", "window", 900, 1800, window="block4")
    t.add_opening("M1", "window", 6400, 1200, window="block4")
    t.add_opening("M5", "door", 3300, 1400, "double", "left")
    t.add_opening("M2", "door", 3500, 1000, "single", "left", "start")
    t.add_opening("M3", "door", 5900, 900, "single", "right", "start")
    t.columns += [Column("C1", 3000, 2850, 300, 300), Column("C2", 100, 2850, 300, 300)]
    t.equipment += [
        Equipment("E1", "Cocina 6 quemadores", "range6", 3700, 650, 1200, 900,
                  block="COCINA_6Q", label="COCINA 6 QUEMADORES", shown_as="leader"),
        Equipment("E2", "Mesón con lavadero", "sink1", 1400, 550, 1900, 700,
                  block="MESON_LAV_1T", label="MESÓN C/LAVADERO", shown_as="leader"),
        Equipment("E3", "Mesón mural", "table", 550, 4400, 1800, 700, 270,
                  block="MESON_180", label="MESÓN MURAL", shown_as="leader"),
        Equipment("E4", "Freidora doble", "fryer", 4700, 650, 600, 900,
                  block="FREIDORA_2C", label="FREIDORA", shown_as="inside"),
        Equipment("E5", "Cámara de congelado", "fridge", 7900, 1000, 1400, 1000, 90,
                  block="REFRIG_CONG", label="CONGELADORA", shown_as="leader"),
        Equipment("E6", "Estantería", "shelf", 6175, 1700, 1600, 450, 270,
                  block="ESTANTE_160", label="ESTANTE", shown_as="leader"),
        Equipment("E7", "Mesón central", "table", 4300, 2900, 1600, 800,
                  block="MESON_160", label="MESÓN CENTRAL", shown_as="inside"),
    ]  # fmt: skip
    t.rooms += [Room("COCINA FRÍA", 2700, 4300), Room("BODEGA SECA", 7300, 3000)]
    s = Style(outline="lines", fill="ansi31", dim_unit="m", unit_doors=True)
    d = Drafter(t, Drawing(50, A2, (95, 100), s))
    d.walls()
    d.columns()
    d.equipment()
    eq = {e.id: e for e in t.equipment}
    d.leader(eq["E1"], (4000, 1650))
    d.leader(eq["E2"], (1700, 1350))
    d.leader(eq["E3"], (1200, 5000))
    d.leader(eq["E5"], (7000, 700))
    d.leader(eq["E6"], (6650, 2300))
    d.rooms()
    d.axis_line("A", (100, -1500), (100, 6700))
    d.axis_line("B", (3000, -1500), (3000, 6700))
    d.axis_line("C", (8600, -1500), (8600, 6700))
    d.axis_line("1", (-1600, 100), (9300, 100))
    d.axis_line("2", (-1600, 2850), (9300, 2850))
    d.axis_line("3", (-1600, 5600), (9300, 5600))
    d.chain("x", (0, 1000, 2800, 6500, 7700, 8700), 0, -500)
    d.chain("x", (100, 3000, 8600), 0, -1100)
    d.chain("y", (100, 2850, 5600), 0, -900)
    d.dim((200, 5500), (5800, 5500), (200, 5250), "x", "5,60 LIBRE", 5600)
    d.dim((5950, 5500), (8500, 5500), (5950, 5250), "x", "2,55 LIBRE", 2550)
    d.north((560, 45))
    d.drawing_title("PLANTA COCINA Y BODEGA", (182, 252), "ESC. 1:50")
    d.frame("CLUB DE CAMPO RÍO CLARO", "PLANTA EQUIPAMIENTO", "1:50", "A-04")
    return Built(t, [d.dwg])


def loaded_kitchen() -> Built:
    """Cocina de hotel muy cargada: más de 30 equipos numerados, repisas de 300 contra el muro,
    ducto de 300 entre dos muros, comedor con mesas redondas, ejes, baldosas y campana."""
    t = Truth()
    t.add_wall("M1", (75, 75), (16225, 75), 150)
    t.add_wall("M2", (16225, 75), (16225, 10225), 150)
    t.add_wall("M3", (16225, 10225), (75, 10225), 150)
    t.add_wall("M4", (75, 10225), (75, 75), 150)
    t.add_wall("M5", (10575, 75), (10575, 10225), 150)
    t.add_wall("T1", (75, 7650), (4050, 7650), 100)
    t.add_wall("T2", (4050, 7650), (4050, 10225), 100)
    t.add_wall("T3", (10575, 7650), (7000, 7650), 100)
    t.add_wall("T4", (7000, 7650), (7000, 10225), 100)
    t.add_opening("M1", "window", 6425, 1500)
    t.add_opening("M1", "window", 11425, 1600)
    t.add_opening("M1", "window", 13925, 1600)
    t.add_opening("M2", "window", 2425, 1800)
    t.add_opening("M2", "window", 5925, 1800)
    t.add_opening("M3", "door", 9875, 1800, "double", "right")
    t.add_opening("M4", "window", 5025, 1200)
    t.add_opening("M5", "pass", 925, 2000)
    t.add_opening("M5", "door", 6125, 1000, "swing")
    t.add_opening("T1", "door", 2725, 900, "single", "left", "start")
    t.add_opening("T3", "door", 375, 900, "single", "right", "start")
    t.columns += [
        Column("C1", 5305, 4905, 400, 400),
        Column("C2", 10575, 4905, 400, 400),
        Column("C3", 16225, 4905, 400, 400),
    ]
    rows: list[tuple[int, str, str, str, float, float, float, float, float]] = [
        (1, "Cocina 6 quemadores", "range6", "COCINA_6Q", 900, 600, 1200, 900, 0),
        (1, "Cocina 6 quemadores", "range6", "COCINA_6Q", 2100, 600, 1200, 900, 0),
        (2, "Plancha churrasquera", "griddle", "PLANCHA_80", 3100, 600, 800, 900, 0),
        (3, "Freidora doble", "fryer", "FREIDORA_2C", 3800, 600, 600, 900, 0),
        (4, "Horno convector", "oven", "HORNO_CONV", 4550, 600, 900, 900, 0),
        (5, "Marmita", "kettle", "MARMITA_100L", 5450, 600, 900, 900, 0),
        (7, "Mesón refrigerado", "table", "MESON_REF_180", 7000, 500, 1800, 700, 0),
        (8, "Lavafondo 2 tazas", "sink2", "LAVAFONDO_2T", 8700, 500, 1400, 700, 0),
        (9, "Refrigerador 2 puertas", "fridge", "REFRIG_2P", 10125, 3900, 1400, 750, 90),
        (10, "Mesón de trabajo", "table", "MESON_240", 2500, 2800, 2400, 800, 0),
        (10, "Mesón de trabajo", "table", "MESON_240", 5100, 2800, 2400, 800, 0),
        (10, "Mesón de trabajo", "table", "MESON_240", 7700, 2800, 2400, 800, 0),
        (10, "Mesón de trabajo", "table", "MESON_240", 2500, 3600, 2400, 800, 180),
        (10, "Mesón de trabajo", "table", "MESON_240", 3000, 6000, 2400, 800, 0),
        (10, "Mesón de trabajo", "table", "MESON_240", 6000, 6000, 2400, 800, 0),
        (11, "Repisa mural", "shelf", "REPISA_180", 300, 2400, 1800, 300, 270),
        (11, "Repisa mural", "shelf", "REPISA_140", 300, 6000, 1400, 300, 270),
        (11, "Repisa mural", "shelf", "REPISA_160", 3850, 9200, 1600, 300, 90),
        (12, "Lavamanos", "basin", "LAVAMANOS", 375, 3650, 500, 450, 270),
        (13, "Lavafondo 3 tazas", "sink3", "LAVAFONDO_3T", 1250, 7250, 1900, 700, 180),
        (14, "Lavavajillas", "dishwasher", "LAVAVAJILLAS", 7500, 7225, 700, 750, 180),
        (15, "Mesón de entrada", "table", "MESON_120", 8500, 7250, 1200, 700, 180),
        (16, "Estantería", "shelf", "ESTANTE_180", 375, 9000, 1800, 450, 270),
        (16, "Estantería", "shelf", "ESTANTE_120", 1300, 9925, 1200, 450, 180),
        (16, "Estantería", "shelf", "ESTANTE_120", 7750, 9925, 1200, 450, 180),
        (16, "Estantería", "shelf", "ESTANTE_120", 9050, 9925, 1200, 450, 180),
        (16, "Estantería", "shelf", "ESTANTE_160", 10275, 8900, 1600, 450, 90),
        (17, "Carro bandejero", "table", "CARRO_BAND", 5500, 6950, 600, 700, 0),
        (18, "Amasadora", "kettle", "AMASADORA", 8600, 5500, 700, 800, 0),
        (19, "Máquina de hielo", "fridge", "MAQ_HIELO", 4450, 7950, 700, 700, 270),
    ]
    rows += [
        (20, "Mesa redonda 4 sillas", "round_table", "MESA_RED_4S", x, y, 1800, 1800, turn)
        for x, turn in ((12200, 0), (14700, 30))
        for y in (1600, 4000, 6400)
    ]
    t.equipment += [
        Equipment(f"E{i}", name, symbol, x, y, w, dp, turn, block, "", "tag", str(tag))
        for i, (tag, name, symbol, block, x, y, w, dp, turn) in enumerate(rows, start=1)
    ]
    hood = Equipment(
        "E99", "Campana central", "hood", 3100, 750, 5600, 1200, 0, "CAMPANA_560", "CAMPANA",
        "leader",
    )  # fmt: skip
    t.equipment.append(hood)
    t.rooms += [
        Room("COCINA CENTRAL", 7600, 4450),
        Room("BODEGA SECA", 1500, 8300),
        Room("CÁMARA", 8600, 8900),
        Room("ACCESO SERVICIO", 5500, 9300),
        Room("COMEDOR", 13400, 8600),
    ]
    s = Style(outline="lines", joined=False, dim_unit="m")
    d = Drafter(t, Drawing(50, A1, (110, 105), s))
    d.tiles((150, 150, 10500, 7600), 330)
    d.walls()
    d.columns()
    d.equipment()
    d.leader(hood, (6000, 1650))
    d.duct((2400, 7700, 2700, 10150))
    d.rooms()
    for name, x in (("A", 75), ("B", 5305), ("C", 10575), ("D", 16225)):
        d.axis_line(name, (x, -2300), (x, 11600))
    for name, y in (("1", 75), ("2", 4905), ("3", 10225)):
        d.axis_line(name, (-2300, y), (17500, y))
    d.chain("x", (0, 6500, 8000, 11500, 13100, 14000, 15600, 16300), 0, -600)
    d.chain("x", (75, 5305, 10575, 16225), 0, -1100)
    d.chain("x", (0, 16300), 0, -1600)
    d.chain("y", (0, 4000, 5200, 10300), 0, -600)
    d.chain("y", (75, 4905, 10225), 0, -1100)
    d.chain("y", (0, 10300), 0, -1600)
    d.chain("x", (0, 4550, 6350, 16300), 10300, 10900)
    d.chain("x", (150, 4000, 4100, 6950, 7050, 10500, 10650, 16150), 9550, 9550)
    d.dim((10650, 7600), (16150, 7600), (10650, 7600), "x", "5,50 APROX.", 5500)
    # El número se corrigió a mano y no se movió el dibujo: mide 1,60.
    d.dim((3700, 4000), (3700, 5600), (3950, 4000), "y", "1,50", 1500)
    d.schedule((500, 110))
    d.north((800, 45))
    d.drawing_title("PLANTA EQUIPAMIENTO COCINA CENTRAL", (270, 352), "ESC. 1:50")
    d.frame("HOTEL QUEBRADA HONDA", "EQUIPAMIENTO GASTRONÓMICO", "1:50", "EQ-02")
    return Built(t, [d.dwg])


def plan_and_elevations() -> Built:
    """Portada, planta y elevaciones. En el DXF, planta y elevaciones comparten espacio modelo."""
    t = Truth()
    t.add_wall("M1", (100, 100), (7300, 100), 200)
    t.add_wall("M2", (7300, 100), (7300, 5300), 200)
    t.add_wall("M3", (7300, 5300), (100, 5300), 200)
    t.add_wall("M4", (100, 5300), (100, 100), 200)
    t.add_wall("T1", (4650, 100), (4650, 5300), 100)
    t.add_opening("T1", "door", 3700, 900, "single", "right", "start")
    t.add_opening("M3", "door", 5200, 1000, "single", "right", "start")
    t.add_opening("M1", "window", 1400, 1600)
    t.equipment += [
        Equipment("E1", "Cocina 6 quemadores", "range6", 800, 650, 1200, 900,
                  block="COCINA_6Q", label="COCINA", shown_as="inside"),
        Equipment("E2", "Mesón de trabajo", "table", 2400, 550, 1800, 700,
                  block="MESON_180", label="MESÓN", shown_as="inside"),
        Equipment("E3", "Lavafondo 1 taza", "sink1", 3900, 550, 1100, 700,
                  block="LAVAFONDO_1T", label="LAVAFONDO", shown_as="inside"),
        Equipment("E4", "Refrigerador 1 puerta", "fridge", 6800, 1100, 800, 800, 90,
                  block="REFRIG_1P", label="REFRIG.", shown_as="inside"),
        Equipment("E5", "Mesa de preparación", "plain", 2300, 3000, 2000, 1000,
                  label="MESA PREPARACIÓN", shown_as="inside"),
    ]  # fmt: skip
    t.rooms += [Room("COCINA", 2300, 4300), Room("BODEGA", 6000, 2800)]
    s = Style(outline="polylines", fill="solid", joined=False, dim_unit="m")
    k = 100.0
    project = "JARDÍN INFANTIL LOS COPIHUES"

    cover = Drafter(Truth(), Drawing(k, A3, (0, 0), s))
    cover.frame(project, "PORTADA E ÍNDICE", "S/E", "00")
    pt = cover.dwg.paper_pt
    cover.add(
        Text("PROYECTO DE COCINA INDUSTRIAL", pt(210, 90), 9 * k, "title"),
        Text(project, pt(210, 112), 6 * k, "title"),
    )
    for i, line in enumerate(("01  PLANTA DE EQUIPAMIENTO", "02  ELEVACIONES A Y B")):
        cover.add(Text(line, pt(210, 150 + 9 * i), 4 * k, "title"))
    cover.add(rect(*pt(120, 135), *pt(300, 170), "frame_thin"))

    d = Drafter(t, Drawing(k, A3, (110, 90), s))
    d.walls()
    d.equipment()
    d.rooms()
    d.chain("x", (0, 1500, 3100, 7400), 0, -900)
    d.chain("x", (0, 7400), 0, -1600)
    d.chain("y", (0, 5400), 0, -900)
    d.chain("x", (0, 1100, 2100, 7400), 5400, 6300)
    d.chain("x", (200, 4600), 2100, 2100)
    d.chain("x", (4700, 7200), 2100, 2100)
    d.north((385, 45))
    d.drawing_title("PLANTA", (147, 175), "ESC. 1:100")
    d.frame(project, "PLANTA DE EQUIPAMIENTO", "1:100", "01")

    # La lámina de elevaciones queda a la derecha de la planta, a 20 mm de papel.
    side = Drafter(Truth(), Drawing(k, A3, (110 - A3[0] - 20, 90), s))
    x0, y0 = side.dwg.paper_pt(80, 95)
    side.elevation(
        (x0, y0), 4400, 2800,
        [(0, 1200, 0, 900, "COCINA"), (1300, 1800, 0, 900, "MESÓN"),
         (3150, 1100, 0, 900, "LAVAFONDO"), (0, 1400, 1950, 500, "CAMPANA"),
         (1500, 1500, 1500, 300, "REPISA")],
        "ELEVACIÓN A",
    )  # fmt: skip
    x1, y1 = side.dwg.paper_pt(240, 95)
    side.elevation(
        (x1, y1), 5000, 2800,
        [(300, 2000, 0, 900, "MESA"), (3000, 800, 0, 2000, "REFRIG.")],
        "ELEVACIÓN B",
    )  # fmt: skip
    side.frame(project, "ELEVACIONES A Y B", "1:100", "02")
    t.decoys.append(Decoy("lámina de elevaciones (solo en el DXF)", side.dwg.sheet))
    return Built(t, [cover.dwg, d.dwg, side.dwg], plan_page=1, dxf_sheets=(1, 2))


def textless_kitchen() -> Built:
    """Dos recintos de 200, 150 y 100; en el PDF las letras son trazos sin nada legible."""
    t = Truth()
    t.add_wall("M1", (100, 75), (7075, 75), 150)
    t.add_wall("M2", (7075, 75), (7075, 5075), 150)
    t.add_wall("M3", (7075, 5075), (100, 5075), 150)
    t.add_wall("M4", (100, 5075), (100, 75), 200)
    t.add_wall("T1", (4750, 75), (4750, 5075), 100)
    t.add_opening("T1", "door", 3325, 900, "swing")
    t.add_opening("T1", "pass", 725, 1500)
    t.add_opening("M1", "window", 1100, 1800, window="block4")
    t.add_opening("M2", "door", 3825, 850, "single", "right", "start")
    t.equipment += [
        Equipment("E1", "Cocina 4 quemadores", "range4", 700, 650, 800, 900,
                  label="COCINA 4Q", shown_as="inside", block="COCINA_4Q"),
        Equipment("E2", "Lavafondo 2 tazas", "sink2", 2900, 500, 1400, 700,
                  label="LAVAFONDO", shown_as="inside", block="LAVAFONDO_2T"),
        Equipment("E3", "Mesón de trabajo", "table", 2400, 2700, 2000, 800,
                  label="MESÓN", shown_as="inside", block="MESON_200"),
        Equipment("E4", "Refrigerador 2 puertas", "fridge", 6625, 1400, 1400, 750, 90,
                  label="REFRIGERADOR", shown_as="inside", block="REFRIG_2P"),
        Equipment("E5", "Estantería", "shelf", 425, 3900, 1500, 450, 270,
                  label="ESTANTE", shown_as="inside", block="ESTANTE_150"),
    ]  # fmt: skip
    t.rooms += [Room("COCINA", 2400, 3900), Room("REPARTO", 5850, 3200)]
    s = Style(outline="lines", dim_unit="cm")
    d = Drafter(t, Drawing(50, A3, (85, 70), s))
    d.walls()
    d.equipment()
    d.rooms()
    d.chain("x", (0, 1200, 3000, 7150), 0, -550)
    d.chain("x", (0, 7150), 0, -1050)
    d.chain("y", (0, 5150), 0, -550)
    d.chain("x", (200, 4700), 1900, 1900)
    d.chain("x", (4800, 7000), 2600, 2600)
    d.chain("y", (0, 3900, 4750, 5150), 7150, 7700)
    d.north((385, 40))
    d.drawing_title("PLANTA COCINA", (156, 190), "ESC. 1:50")
    d.frame("ESCUELA LAS ARAUCARIAS", "PLANTA GENERAL", "1:50", "A-02")
    return Built(t, [d.dwg])


SAMPLES: list[Sample] = [
    Sample(
        "rectangulo",
        "Rectángulo; muros en líneas sueltas; bloques con nombre; cotas en m.",
        rectangle,
        PdfStyle(text="truetype", arcs="bezier"),
        DxfStyle("mm", to_dxf.INSUNITS["mm"], LAYERS_ES),
    ),
    Sample(
        "cocina_l",
        "L con ANSI31; rectángulos con texto adentro; cotas en cm con el texto cortando la línea.",
        l_kitchen,
        PdfStyle(text="shx", arcs="segments", color=False, chain_lines=True),
        DxfStyle("cm", to_dxf.INSUNITS["cm"], LAYERS_AIA),
    ),
    Sample(
        "recintos",
        "Cuatro recintos con relleno sólido y nómina; DXF en metros que dice pulgadas.",
        rooms_kitchen,
        PdfStyle(text="cid", layers=LAYERS_ES, triangles=True, dashes="pieces"),
        DxfStyle("m", to_dxf.INSUNITS["in"], LAYERS_ES),
    ),
    Sample(
        "muro_inclinado",
        "Muro inclinado y pilar; todo en la capa 0 y sin unidad declarada; página con /Rotate 90.",
        slanted_kitchen,
        PdfStyle(unit=1.0, text="truetype", arcs="bezier", rotate=90, color=False),
        DxfStyle("mm", to_dxf.INSUNITS["none"]),
    ),
    Sample(
        "reducido",
        "La viñeta dice 1:50 y salió a 1:67,5; DXF en metros con coordenadas UTM y capas apagadas.",
        reduced_kitchen,
        PdfStyle(unit=0.06, text="cid", arcs="segments", reduce=1.35),
        DxfStyle(
            "m", to_dxf.INSUNITS["m"], LAYERS_ES, (350120.4, 6300215.75), mtext=True, junk=True
        ),
    ),
    Sample(
        "cargado",
        "Cocina de hotel con más de 30 equipos numerados, ejes, baldosas, ducto y comedor.",
        loaded_kitchen,
        PdfStyle(text="truetype", arcs="bezier", dashes="pieces", layers=LAYERS_AIA),
        DxfStyle("mm", to_dxf.INSUNITS["mm"], LAYERS_AIA, duplicates=True),
    ),
    Sample(
        "planta_elevacion",
        "PDF de tres páginas (portada, planta, elevaciones); en el DXF van lado a lado.",
        plan_and_elevations,
        PdfStyle(text="shx", arcs="segments"),
        DxfStyle("cm", to_dxf.INSUNITS["cm"], LAYERS_ES),
    ),
    Sample(
        "sin_texto",
        "PDF sin texto legible ni anotaciones: hay que calibrar; DXF en cm sin unidad declarada.",
        textless_kitchen,
        PdfStyle(text="strokes", arcs="segments", color=False),
        DxfStyle("cm", to_dxf.INSUNITS["none"], LAYERS_AIA, mtext=True),
    ),
    Sample(
        "escaneado",
        "El rectángulo impreso y escaneado: una imagen gris, algo chueca, sin líneas.",
        rectangle,
        PdfStyle(text="truetype", scan=True),
        DxfStyle("m", to_dxf.INSUNITS["m"], LAYERS_AIA),
        pdf_content="scan",
    ),
]
