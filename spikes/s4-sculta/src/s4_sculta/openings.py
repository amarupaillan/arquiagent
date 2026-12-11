"""Opening positions: where the door and window corners must be in the GLB, from plan.json.

Each opening has 8 corners: 2 along the wall (offset, offset+width) x 2 faces (-t/2, +t/2)
x 2 heights (sill, head). A sill of 0 is taken as z=0, the floor face of the wall.
Corners are computed in Sculta world mm and compared with the GLB triangle vertices.
"""

from __future__ import annotations

import math

from s4_sculta.glb import Vec3
from s4_sculta.plan import Opening, Plan


def _corners_of(plan: Plan, opening: Opening) -> list[tuple[str, Vec3]]:
    t = plan.wall_thickness
    wall = plan.wall(opening.wall_id)
    length = wall.axis_length
    ux = (wall.b.x - wall.a.x) / length
    uy = (wall.b.y - wall.a.y) / length
    nx, ny = -uy, ux  # unit normal to the wall axis
    out: list[tuple[str, Vec3]] = []
    for s in (opening.offset, opening.offset + opening.width):
        for face in (-t / 2, t / 2):
            for z in (opening.sill, opening.head):
                x = wall.a.x + ux * s + nx * face
                y = wall.a.y + uy * s + ny * face
                out.append((f"{opening.id}[s={s:g},face={face:+g},z={z:g}]", (x, y, z)))
    return out


def expected_opening_corners(plan: Plan) -> list[tuple[str, Vec3]]:
    return [item for opening in plan.openings for item in _corners_of(plan, opening)]


def missing_opening_corners(
    triangles_by_wall: dict[str, list[tuple[Vec3, Vec3, Vec3]]], plan: Plan, tol_mm: float = 1.0
) -> list[str]:
    """Labels of expected opening corners with no GLB vertex within tol_mm of them."""
    vertex_sets = {
        wall_id: {v for tri in tris for v in tri} for wall_id, tris in triangles_by_wall.items()
    }
    missing: list[str] = []
    for opening in plan.openings:
        vertices = vertex_sets[opening.wall_id]
        for label, corner in _corners_of(plan, opening):
            if not any(math.dist(v, corner) <= tol_mm for v in vertices):
                missing.append(label)
    return missing
