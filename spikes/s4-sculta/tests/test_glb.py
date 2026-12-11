"""GLB checks against the plan: hermetic file, names, bounding boxes (1 mm), volumes, units."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from s4_sculta.build import BuildResult, build_scene
from s4_sculta.glb import find_uris, node_meshes, read_glb
from s4_sculta.openings import expected_opening_corners, missing_opening_corners
from s4_sculta.pipe import expected_part_names
from s4_sculta.plan import Plan, expected_solids

PLAN_PATH = Path(__file__).resolve().parents[1] / "plan.json"

BBOX_TOL_MM = 1.0
VOLUME_REL_TOL = 1e-5


@pytest.fixture(scope="module")
def glb(built: BuildResult):  # type: ignore[no-untyped-def]
    return read_glb(built.glb_path)


@pytest.fixture(scope="module")
def meshes(glb):  # type: ignore[no-untyped-def]
    return {m.name: m for m in node_meshes(glb)}


def test_glb_header_and_chunks_parse(glb) -> None:  # type: ignore[no-untyped-def]
    assert glb.json["asset"]["version"] == "2.0"
    assert glb.bin, "binary chunk must be present"
    assert glb.json["nodes"], "scene must have nodes"


def test_glb_is_hermetic_no_external_uris(glb) -> None:  # type: ignore[no-untyped-def]
    assert find_uris(glb.json) == []
    assert all("uri" not in buffer for buffer in glb.json["buffers"])


def test_glb_declares_mm_source_and_y_up(glb) -> None:  # type: ignore[no-untyped-def]
    extras = glb.json["asset"]["extras"]
    assert extras["sculta_unit"] == "mm"
    assert extras["sculta_yup"] is True


def test_node_names_are_the_stable_ids(glb, plan: Plan) -> None:  # type: ignore[no-untyped-def]
    names = [n["name"] for n in glb.json["nodes"]]
    assert sorted(names) == sorted(expected_part_names(plan))


def test_bounding_boxes_match_plan_within_1mm(meshes, plan: Plan) -> None:  # type: ignore[no-untyped-def]
    for solid in expected_solids(plan):
        mesh = meshes[solid.name]
        for got, want in zip(mesh.lo, solid.lo, strict=True):
            assert abs(got - want) <= BBOX_TOL_MM, (solid.name, "min", got, want)
        for got, want in zip(mesh.hi, solid.hi, strict=True):
            assert abs(got - want) <= BBOX_TOL_MM, (solid.name, "max", got, want)


def test_volumes_match_plan(meshes, plan: Plan) -> None:  # type: ignore[no-untyped-def]
    for solid in expected_solids(plan):
        got = meshes[solid.name].volume
        assert abs(got - solid.volume) <= VOLUME_REL_TOL * solid.volume, (solid.name, got)


def test_openings_are_subtracted_by_boolean(meshes) -> None:  # type: ignore[no-untyped-def]
    # wall_01: 4950 x 150 x 2650 minus door 900 x 150 x 2100 (sill 0, head 2100).
    assert abs(meshes["wall_01"].volume - 1_684_125_000.0) <= 1_000.0
    # wall_02: 3750 x 150 x 2650 minus window 1200 x 150 x 1200 (sill 900, head 2100).
    assert abs(meshes["wall_02"].volume - 1_274_625_000.0) <= 1_000.0


def test_ceiling_plane_is_at_2650(meshes, plan: Plan) -> None:  # type: ignore[no-untyped-def]
    assert abs(meshes["soffit_01"].hi[2] - 2650.0) <= BBOX_TOL_MM
    assert abs(meshes[plan.room.ceiling_id].lo[2] - 2650.0) <= BBOX_TOL_MM
    assert abs(max(meshes[w.id].hi[2] for w in plan.walls) - 2650.0) <= BBOX_TOL_MM


def test_gltf_is_in_metres(glb) -> None:  # type: ignore[no-untyped-def]
    # Floor starts at x=75 mm and ends at x=4725 mm, so glTF x range is 0.075 .. 4.725 m.
    floor = next(n for n in glb.json["nodes"] if n["name"] == "floor_01")
    accessor = glb.json["accessors"][
        glb.json["meshes"][floor["mesh"]]["primitives"][0]["attributes"]["POSITION"]
    ]
    assert abs(accessor["min"][0] - 0.075) < 1e-6
    assert abs(accessor["max"][0] - 4.725) < 1e-6


def _triangles(meshes) -> dict[str, list]:  # type: ignore[no-untyped-def]
    return {name: mesh.triangles for name, mesh in meshes.items()}


def test_opening_corners_match_plan_positions(meshes, plan: Plan) -> None:  # type: ignore[no-untyped-def]
    # 2 openings x 8 corners (2 along the wall x 2 faces x 2 heights) must exist as GLB vertices.
    assert len(expected_opening_corners(plan)) == 16
    assert missing_opening_corners(_triangles(meshes), plan) == []


def test_opening_position_check_fails_when_window_moves(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, plan: Plan
) -> None:
    # Build a scene from a plan where window_01.offset is 1900 (not 2000), then compare it
    # against the real plan.json. The comparison must report the window and not the door.
    raw = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    window = next(o for o in raw["openings"] if o["id"] == "window_01")
    assert window["offset"] == 2000
    window["offset"] = 1900
    mutated = tmp_path / "plan-window-1900.json"
    mutated.write_text(json.dumps(raw), encoding="utf-8")
    result = build_scene(mutated, tmp_path / "out")
    moved = {m.name: m for m in node_meshes(read_glb(result.glb_path))}
    missing = missing_opening_corners(_triangles(moved), plan)
    assert missing, "a moved window must not match the real plan"
    assert all(label.startswith("window_01") for label in missing), missing
    assert len(missing) == 8, missing  # all 8 corners of the window move, no door corner does
