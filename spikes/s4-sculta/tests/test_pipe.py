"""Generator rules: one named part per entity, one cut per opening, deterministic output."""

from __future__ import annotations

from pathlib import Path

from s4_sculta.pipe import build_pipe, expected_part_names
from s4_sculta.plan import Plan, load_plan

PLAN_PATH = Path(__file__).resolve().parents[1] / "plan.json"


def _top_level_names(script: str) -> list[str]:
    names = []
    for line in script.splitlines():
        if line and not line.startswith(" ") and " = " in line:
            names.append(line.split(" = ", 1)[0])
    return names


def test_one_named_part_per_entity(plan: Plan) -> None:
    names = _top_level_names(build_pipe(plan))
    assert names == expected_part_names(plan)


def test_part_names_are_stable_ids(plan: Plan) -> None:
    names = set(_top_level_names(build_pipe(plan)))
    stable = {w.id for w in plan.walls} | {e.id for e in plan.equipment}
    stable |= {s.id for s in plan.soffits} | {plan.room.floor_id, plan.room.ceiling_id}
    assert names == stable


def test_each_opening_is_one_boolean_cut_on_its_wall(plan: Plan) -> None:
    script = build_pipe(plan)
    for wall in plan.walls:
        lines = script.splitlines()
        start = next(i for i, line in enumerate(lines) if line.startswith(f"{wall.id} = "))
        block_lines = [lines[start]]
        for line in lines[start + 1 :]:
            if not line.startswith(" "):
                break
            block_lines.append(line)
        block = "\n".join(block_lines)
        count = sum(1 for o in plan.openings if o.wall_id == wall.id)
        assert block.count("cut(") == count, wall.id


def test_walls_are_boxes_moved_to_their_axis(plan: Plan) -> None:
    script = build_pipe(plan)
    assert "wall_01 = box(4950, 150, 2650, z0=0)" in script
    assert "| move(2400, 0, 0)" in script


def test_units_line_is_first_and_mm(plan: Plan) -> None:
    assert build_pipe(plan).splitlines()[0] == 'units("mm")'


def test_generation_is_deterministic() -> None:
    first = build_pipe(load_plan(PLAN_PATH))
    second = build_pipe(load_plan(PLAN_PATH))
    assert first == second
