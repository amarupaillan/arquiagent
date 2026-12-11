"""Probes for the README limits, run with the real CLI under --strict.

- A sloped slab (rot) and a loft between two rectangles.
- The loft probe records observed mesh behaviour (volume, missing rectangle corners).
  Its cause is not verified. These tests document what the mesh does, not why.

Not covered: a gable roof whose two slopes meet at a ridge, and openings through a sloped plane.
"""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path
from typing import Any

from s4_sculta.build import sculta_binary, strict_eval_command
from s4_sculta.glb import Vec3, node_meshes, read_glb

SHED = (
    'units("mm")\nroof_shed = box(4800, 3600, 150, z0=0) | rot(0, 10, 0) | move(2400, 1800, 2700)\n'
)
LOFT = (
    'units("mm")\n'
    "roof_frustum = loft([(2650, [(0, 0), (4800, 0), (4800, 3600), (0, 3600)]),"
    " (3650, [(1200, 900), (3600, 900), (3600, 2700), (1200, 2700)])], segs=8)\n"
)


def _run_strict(script_text: str, tmp_path: Path) -> tuple[dict[str, Any], list[str]]:
    (tmp_path / "probe.sculta").write_text(script_text, encoding="utf-8")
    argv = strict_eval_command(sculta_binary(), "probe.sculta", "probe.glb", "probe.png")
    proc = subprocess.run(argv, cwd=tmp_path, capture_output=True, text=True, check=False)
    assert argv[1:3] == ["eval", "--strict"], argv
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout)
    assert report["ok"] is True
    return report, argv


def test_sloped_slab_passes_strict_and_matches_rotation_about_origin(tmp_path: Path) -> None:
    report, _ = _run_strict(SHED, tmp_path)
    part = report["parts"]["roof_shed"]
    assert part["watertight"] is True and part["non_manifold_edges"] == 0
    # box(z0=0) spans z 0..150 and rot(0,10,0) pivots at the origin, then move adds 2700 to z.
    sin10, cos10 = math.sin(math.radians(10)), math.cos(math.radians(10))
    assert math.isclose(part["bbox_min"][2], 2700 - 2400 * sin10, abs_tol=1.0)
    assert math.isclose(part["bbox_max"][2], 2700 + 2400 * sin10 + 150 * cos10, abs_tol=1.0)


# Rectangle corners of the two loft sections. Each is (x, y, z) in Sculta world mm.
BOTTOM_CORNERS: list[Vec3] = [(0, 0, 2650), (4800, 0, 2650), (4800, 3600, 2650), (0, 3600, 2650)]
TOP_CORNERS: list[Vec3] = [
    (1200, 900, 3650),
    (3600, 900, 3650),
    (3600, 2700, 3650),
    (1200, 2700, 3650),
]


def _has_vertex_near(vertices: list[Vec3], point: Vec3, tol: float = 1.0) -> bool:
    return any(math.dist(v, point) <= tol for v in vertices)


def test_loft_passes_strict_with_measured_volume_and_missing_corners(tmp_path: Path) -> None:
    report, _ = _run_strict(LOFT, tmp_path)
    part = report["parts"]["roof_frustum"]
    assert part["watertight"] is True and part["non_manifold_edges"] == 0
    assert math.isclose(part["bbox_min"][2], 2650.0, abs_tol=1.0)
    assert math.isclose(part["bbox_max"][2], 3650.0, abs_tol=1.0)

    # Observed mesh behaviour (cause not verified): the measured volume, and 4 of the 8
    # rectangle corners absent from the GLB vertices. The mesh has 16 unique vertices in total.
    assert abs(part["volume"] - 9_555_000_000.0) <= 10_000.0
    vertices = [
        v for tri in node_meshes(read_glb(tmp_path / "probe.glb"))[0].triangles for v in tri
    ]
    present = [c for c in BOTTOM_CORNERS + TOP_CORNERS if _has_vertex_near(vertices, c)]
    absent = [c for c in BOTTOM_CORNERS + TOP_CORNERS if not _has_vertex_near(vertices, c)]
    assert absent == [(4800, 0, 2650), (0, 3600, 2650), (3600, 900, 3650), (1200, 2700, 3650)]
    assert len(present) == 4
