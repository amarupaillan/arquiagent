"""Deterministic plan -> Sculta-Pipe generator (no AI involved).

Rules (docs/PLAN.md A9):
- wall = box extruded along its axis; openings are subtracted with booleans (cut);
- floor per room, ceiling plane, soffit as a solid;
- every named part is called exactly like its stable_id, so it can be selected in the viewer.
"""

from __future__ import annotations

from s4_sculta.plan import (
    CEILING_THICKNESS_MM,
    CUT_BELOW_SILL_MM,
    CUT_DEPTH_FACTOR,
    FLOOR_THICKNESS_MM,
    Plan,
    Point,
    Wall,
    wall_length_with_corners,
)


def num(value: float) -> str:
    """Format a float for Sculta-Pipe: fixed 6 decimals, trailing zeros removed."""
    text = f"{value:.6f}".rstrip("0").rstrip(".")
    return "0" if text in ("", "-0") else text


def _points(poly: tuple[Point, ...]) -> str:
    return "[" + ", ".join(f"({num(p.x)}, {num(p.y)})" for p in poly) + "]"


def _wall_expr(plan: Plan, wall: Wall) -> str:
    t = plan.wall_thickness
    length = wall_length_with_corners(wall, t)
    mid = wall.midpoint
    lines = [f"box({num(length)}, {num(t)}, {num(plan.ceiling_z)}, z0=0)"]
    for opening in plan.openings:
        if opening.wall_id != wall.id:
            continue
        # Local frame: origin at the wall midpoint, +X from a to b, so the a-end is at -axis/2.
        local_x = -wall.axis_length / 2 + opening.offset + opening.width / 2
        # The cutter top is exactly the head. Its bottom is exactly the sill, except for a
        # sill at floor level, where it starts below z=0 to avoid a coplanar bottom face.
        cutter_z = opening.sill if opening.sill > 0 else -CUT_BELOW_SILL_MM
        cutter_h = opening.head - cutter_z
        lines.append(
            f"| cut(box({num(opening.width)}, {num(t * CUT_DEPTH_FACTOR)}, {num(cutter_h)}, "
            f"z0={num(cutter_z)}), at=({num(local_x)}, 0, 0))"
        )
    lines.append(f"| rot(0, 0, {num(wall.angle_deg)})")
    lines.append(f"| move({num(mid.x)}, {num(mid.y)}, 0)")
    return "\n  ".join(lines)


def build_pipe(plan: Plan) -> str:
    """Return the Sculta-Pipe script for a validated plan."""
    out: list[str] = ['units("mm")']
    for wall in plan.walls:
        out.append(f"{wall.id} = {_wall_expr(plan, wall)}")

    for equip in plan.equipment:
        out.append(
            f"{equip.id} = box({num(equip.w)}, {num(equip.d)}, {num(equip.h)}, z0=0)"
            f" | rot(0, 0, {num(equip.rotation)})"
            f" | move({num(equip.position.x)}, {num(equip.position.y)}, 0)"
        )

    for soffit in plan.soffits:
        z0 = plan.ceiling_z - soffit.drop
        out.append(
            f"{soffit.id} = extrude2d({_points(soffit.polygon)}, {num(z0)}, {num(plan.ceiling_z)})"
        )

    room = plan.room
    out.append(
        f"{room.floor_id} = extrude2d({_points(room.polygon)}, {num(-FLOOR_THICKNESS_MM)}, 0)"
    )
    out.append(
        f"{room.ceiling_id} = extrude2d({_points(room.polygon)}, "
        f"{num(plan.ceiling_z)}, {num(plan.ceiling_z + CEILING_THICKNESS_MM)})"
    )
    return "\n".join(out) + "\n"


def expected_part_names(plan: Plan) -> list[str]:
    """Names that must appear as GLB nodes, in plan order."""
    names = [w.id for w in plan.walls]
    names += [e.id for e in plan.equipment]
    names += [s.id for s in plan.soffits]
    names += [plan.room.floor_id, plan.room.ceiling_id]
    return names
