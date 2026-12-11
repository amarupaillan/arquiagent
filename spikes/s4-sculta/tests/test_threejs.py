"""three.js loads the GLB: headless GLTFLoader.parse under Node.

Requires viewer/node_modules (pnpm install in viewer/).
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from s4_sculta.build import BuildResult

VIEWER = Path(__file__).resolve().parents[1] / "viewer"


def test_three_gltf_loader_parses_scene(built: BuildResult) -> None:
    proc = subprocess.run(
        ["node", "check-load.mjs", str(built.glb_path)],
        cwd=VIEWER,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    report = json.loads(proc.stdout.split("\nOK:")[0])
    assert report["meshCount"] == 11
    assert report["three"] == "187"
