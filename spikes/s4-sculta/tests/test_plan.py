"""One test per validation rule in plan.load_plan."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from s4_sculta.plan import PlanError, load_plan

PLAN_PATH = Path(__file__).resolve().parents[1] / "plan.json"


def _raw() -> dict[str, Any]:
    return json.loads(PLAN_PATH.read_text(encoding="utf-8"))


def _load_mutated(tmp_path: Path, mutate: Callable[[dict[str, Any]], None]) -> None:
    raw = _raw()
    mutate(raw)
    path = tmp_path / "plan.json"
    path.write_text(json.dumps(raw), encoding="utf-8")
    load_plan(path)


def test_reference_plan_is_valid() -> None:
    plan = load_plan(PLAN_PATH)
    assert len(plan.walls) == 4
    assert len(plan.openings) == 2
    assert {o.type for o in plan.openings} == {"door", "window"}
    assert len(plan.equipment) == 4
    assert len(plan.soffits) == 1
    assert plan.ceiling_z == 2650


def test_units_must_be_mm(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="units"):
        _load_mutated(tmp_path, lambda r: r.update(units="m"))


def test_ids_must_be_unique(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="unique"):
        _load_mutated(tmp_path, lambda r: r["equipment"][1].update(id="equip_01"))


def test_ids_must_be_valid_sculta_identifiers(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="identifier"):
        _load_mutated(tmp_path, lambda r: r["equipment"][0].update(id="Equip-01"))


def test_opening_must_reference_existing_wall(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="unknown wall"):
        _load_mutated(tmp_path, lambda r: r["openings"][0].update(wall_id="wall_99"))


def test_opening_must_fit_inside_its_wall(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="does not fit"):
        _load_mutated(tmp_path, lambda r: r["openings"][0].update(offset=4000))


def test_opening_head_cannot_exceed_ceiling(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="head"):
        _load_mutated(tmp_path, lambda r: r["openings"][0].update(head=2700))


def test_opening_sill_cannot_be_negative(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="sill"):
        _load_mutated(tmp_path, lambda r: r["openings"][1].update(sill=-10))


def test_soffit_depth_must_match_polygon(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="depth"):
        _load_mutated(tmp_path, lambda r: r["soffits"][0].update(depth=500))


def test_soffit_drop_must_be_below_ceiling(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="drop"):
        _load_mutated(tmp_path, lambda r: r["soffits"][0].update(drop=2650))


def test_equipment_must_stay_inside_room(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="outside the room"):
        _load_mutated(tmp_path, lambda r: r["equipment"][0]["position"].update(x=50))


def test_equipment_footprint_must_be_positive(tmp_path: Path) -> None:
    with pytest.raises(PlanError, match="footprint"):
        _load_mutated(tmp_path, lambda r: r["equipment"][0]["footprint"].update(w=0))
