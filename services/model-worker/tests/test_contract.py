"""The Python copy of the contract refuses what packages/scan-contract refuses."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from model_worker import contract
from model_worker.contract import ScanGeometry
from pydantic import BaseModel, ValidationError

CONTRACT = Path(__file__).resolve().parents[3] / "packages" / "scan-contract"


def kitchen() -> Any:
    return json.loads((CONTRACT / "fixtures" / "geometry-l-kitchen.json").read_text("utf-8"))


def test_accepts_the_kitchen_and_gives_it_back_unchanged() -> None:
    geometry = ScanGeometry.model_validate_json(json.dumps(kitchen()))
    assert json.loads(geometry.to_json()) == kitchen()


def _mirror(g: Any) -> None:
    for corner in g["corners"]:
        corner["x"] = -corner["x"]


BREAKS: dict[str, Callable[[Any], Any]] = {
    "millimetres": lambda g: g.update(units="mm"),
    "repeated id": lambda g: g["boxes"][0].update(id="m1"),
    "wall that skips a corner": lambda g: g["walls"][0].update(to="c3"),
    "wall that starts elsewhere": lambda g: g["walls"][0].update({"from": "c2"}),
    "missing wall": lambda g: g["walls"].pop(),
    "opening past its wall": lambda g: g["openings"][0].update(offset=3.6),
    "opening without a wall": lambda g: g["openings"][0].update(wall="m9"),
    "mirrored room": _mirror,
    "photo path": lambda g: g["photos"][0].update(file="../secret.jpg"),
    "photo of nothing": lambda g: g["photos"][0].update(sees=["b9"]),
    "turn that is not one": lambda g: g["photos"][0].update(rotation=[1, 1, 0, 0]),
    "box in no photo": lambda g: g["boxes"][0].update(photos=["f9"]),
    "unknown key": lambda g: g.update(mm_per_unit=1250),
    "infinite": lambda g: g["corners"][0].update(x=float("inf")),
    "unknown warning": lambda g: g["warnings"].append({"code": "X", "ids": [], "message": "x"}),
}


@pytest.mark.parametrize("name", BREAKS)
def test_refuses(name: str) -> None:
    value = kitchen()
    BREAKS[name](value)
    with pytest.raises(ValidationError):
        ScanGeometry.model_validate_json(json.dumps(value))


PARTS: dict[str, tuple[type[BaseModel], str | None]] = {
    "geometry": (ScanGeometry, None),
    "corner": (contract.Corner, "corners"),
    "wall": (contract.Wall, "walls"),
    "opening": (contract.Opening, "openings"),
    "box": (contract.Box, "boxes"),
    "photo": (contract.Photo, "photos"),
    "warning": (contract.Warning_, "warnings"),
}
LIMITS = ("minimum", "maximum", "exclusiveMinimum", "maxLength", "minLength", "maxItems", "enum")


@pytest.mark.parametrize("name", PARTS)
def test_fields_and_limits_are_those_of_the_schema(name: str) -> None:
    model, key = PARTS[name]
    schema = json.loads((CONTRACT / "schema" / "scan-geometry.schema.json").read_text("utf-8"))
    theirs = schema["properties"][key]["items"] if key else schema
    ours = model.model_json_schema(by_alias=True)
    assert set(ours["properties"]) == set(theirs["properties"])
    assert set(ours["required"]) == set(theirs["required"])
    for field, rule in theirs["properties"].items():
        for limit in LIMITS:
            if limit in rule:
                assert ours["properties"][field].get(limit) == rule[limit], (field, limit)
