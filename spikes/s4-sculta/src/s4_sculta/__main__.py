"""Entry point: `PYTHONPATH=src uv run python -m s4_sculta [plan.json] [out_dir]`.

Needs SCULTA_BIN or `sculta` on PATH.
"""

from __future__ import annotations

import sys
from pathlib import Path

from s4_sculta.build import build_scene
from s4_sculta.evidence import strict_run_text

SPIKE = Path(__file__).resolve().parents[2]


def main(argv: list[str]) -> int:
    plan_path = Path(argv[0]) if argv else SPIKE / "plan.json"
    out_dir = Path(argv[1]) if len(argv) > 1 else SPIKE / "out"
    result = build_scene(plan_path, out_dir)
    parts = len(result.report["parts"])
    evidence_dir = SPIKE / "evidence"
    evidence_dir.mkdir(exist_ok=True)
    text = strict_run_text(result.report, result.cli_version, result.script_path.name)
    (evidence_dir / "strict-run.txt").write_text(text, encoding="utf-8")
    print(f"ok: {parts} parts, cli {result.cli_version}, cli {result.report['elapsed_ms']:.1f} ms")
    print(f"glb: {result.glb_path}")
    print(f"png: {result.png_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
