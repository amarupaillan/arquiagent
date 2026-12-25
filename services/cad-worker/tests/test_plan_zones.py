"""Zonas para leer un plano por partes, y los avisos de avance del lector."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from cad_worker.plan_import.read import answer
from cad_worker.plan_import.zones import BORDER_MM, MAX_ZONES, zones

from tests.cad_samples import SAMPLES


def test_cores_tile_the_plan_and_reach_past_it() -> None:
    cut = zones((1000, 2000, 26_000, 14_000))
    assert len(cut) == 6  # 3 columnas de 8,3 m y 2 filas de 6 m
    area = sum((z.core[2] - z.core[0]) * (z.core[3] - z.core[1]) for z in cut)
    assert area == pytest.approx(25_000 * 12_000)
    assert cut[0].core[2] == cut[1].core[0]
    assert cut[0].reach[2] - cut[1].reach[0] == pytest.approx(2 * BORDER_MM)


def test_every_point_has_one_owner_even_on_a_shared_edge() -> None:
    cut = zones((0, 0, 25_000, 12_000))
    xs = [0, cut[0].core[2], cut[1].core[2], 25_000, 12_345]
    ys = [0, cut[0].core[3], 12_000, 700]
    for point in [(x, y) for x in xs for y in ys]:
        assert sum(zone.owns(point) for zone in cut) == 1, point
    assert cut[1].owns((cut[0].core[2], 100))


def test_a_huge_plan_gets_bigger_zones_not_more_of_them() -> None:
    assert len(zones((0, 0, 200_000, 200_000))) <= MAX_ZONES


def test_the_reader_tells_the_sheet_and_then_the_walls(tmp_path: Path) -> None:
    source = tmp_path / "plano.dxf"
    SAMPLES[0].write_dxf(source)
    seen: list[dict[str, Any]] = []
    out = answer({"path": str(source), "kind": "dxf"}, seen.append)
    assert [event["step"] for event in seen] == ["open", "structure", "equipment", "furniture"]
    assert seen[0]["sheet"]["trace"] == out["trace"]
    walls = seen[1]["ops"]
    assert walls and walls == out["ops"][: len(walls)]
    assert seen[1]["found"]["walls"] == sum(op["op"] == "wall.add" for op in out["ops"])
    assert [op for event in seen for op in event["ops"]] == out["ops"]
    assert [piece for event in seen for piece in event["pieces"]] == out["pieces"]
