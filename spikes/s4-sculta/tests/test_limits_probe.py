"""Probes for the README limits: a sloped slab (rot) and a loft, run with the real CLI --strict.

Not covered here: a gable roof whose two slopes meet at a ridge, and openings cut through a
sloped plane. Those are listed as not verified in README.md.
"""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

from s4_sculta.build import sculta_binary, strict_eval_command

SHED = (
    'units("mm")\nroof_shed = box(4800, 3600, 150, z0=0) | rot(0, 10, 0) | move(2400, 1800, 2700)\n'
)
LOFT = (
    'units("mm")\n'
    "roof_frustum = loft([(2650, [(0, 0), (4800, 0), (4800, 3600), (0, 3600)]),"
    " (3650, [(1200, 900), (3600, 900), (3600, 2700), (1200, 2700)])], segs=8)\n"
)


def _run_strict(script_text: str, tmp_path: Path) -> dict:  # type: ignore[type-arg]
    script = tmp_path / "probe.sculta"
    script.write_text(script_text, encoding="utf-8")
    glb = tmp_path / "probe.glb"
    png = tmp_path / "probe.png"
    proc = subprocess.run(
        strict_eval_command(sculta_binary(), script, glb, png),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout)
    assert report["ok"] is True
    return report


def test_sloped_slab_passes_strict_and_matches_rotation_about_origin(tmp_path: Path) -> None:
    report = _run_strict(SHED, tmp_path)
    part = report["parts"]["roof_shed"]
    assert part["watertight"] is True and part["non_manifold_edges"] == 0
    # box(z0=0) spans z 0..150 and rot(0,10,0) pivots at the origin, then move adds 2700 to z.
    sin10, cos10 = math.sin(math.radians(10)), math.cos(math.radians(10))
    assert math.isclose(part["bbox_min"][2], 2700 - 2400 * sin10, abs_tol=1.0)
    assert math.isclose(part["bbox_max"][2], 2700 + 2400 * sin10 + 150 * cos10, abs_tol=1.0)


def test_loft_between_two_rectangles_passes_strict(tmp_path: Path) -> None:
    report = _run_strict(LOFT, tmp_path)
    part = report["parts"]["roof_frustum"]
    assert part["watertight"] is True and part["non_manifold_edges"] == 0
    assert math.isclose(part["bbox_min"][2], 2650.0, abs_tol=1.0)
    assert math.isclose(part["bbox_max"][2], 3650.0, abs_tol=1.0)
