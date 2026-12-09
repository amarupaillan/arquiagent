"""Deterministic text evidence of a strict run (no timestamps, no timings, no absolute paths)."""

from __future__ import annotations

from typing import Any

from s4_sculta.build import SCULTA_COMMIT


def strict_run_text(report: dict[str, Any], cli_version: str, script_name: str) -> str:
    lines = [
        f"cli: {cli_version}",
        f"commit: {SCULTA_COMMIT}",
        "command: sculta eval --strict --scene --unit mm --pivot origin --json "
        f"--out scene.glb --render preview.png --view quad {script_name}",
        f"ok: {str(report['ok']).lower()}",
        f"parts: {len(report['parts'])}",
        "",
    ]
    for name in sorted(report["parts"]):
        part = report["parts"][name]
        lines.append(
            f"{name} watertight={str(part['watertight']).lower()} "
            f"non_manifold_edges={part['non_manifold_edges']} "
            f"volume_mm3={part['volume']:.0f}"
        )
    return "\n".join(lines) + "\n"
