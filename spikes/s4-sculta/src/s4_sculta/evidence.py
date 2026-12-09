"""Deterministic text evidence of a strict run: the argv that was executed, no timestamps."""

from __future__ import annotations

import os
from collections.abc import Sequence
from typing import Any

from s4_sculta.build import SCULTA_COMMIT


def strict_run_text(report: dict[str, Any], cli_version: str, argv: Sequence[str]) -> str:
    """Render the evidence. argv is the executed command; the binary is reduced to its base name."""
    command = " ".join([os.path.basename(argv[0]), *argv[1:]])
    lines = [
        f"cli: {cli_version}",
        f"commit: {SCULTA_COMMIT}",
        f"argv: {command}",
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
