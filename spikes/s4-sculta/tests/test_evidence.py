"""evidence/strict-run.txt must match the argv captured from a fresh strict run."""

from __future__ import annotations

from pathlib import Path

from s4_sculta.build import BuildResult
from s4_sculta.evidence import strict_run_text

EVIDENCE = Path(__file__).resolve().parents[1] / "evidence" / "strict-run.txt"


def test_evidence_file_matches_fresh_strict_run(built: BuildResult) -> None:
    assert built.argv[1:3] == ("eval", "--strict"), built.argv
    fresh = strict_run_text(built.report, built.cli_version, built.argv)
    assert EVIDENCE.read_text(encoding="utf-8") == fresh


def test_evidence_lists_eleven_watertight_parts() -> None:
    lines = EVIDENCE.read_text(encoding="utf-8").splitlines()
    assert "ok: true" in lines
    assert "parts: 11" in lines
    part_lines = [line for line in lines if " watertight=" in line]
    assert len(part_lines) == 11
    assert all("watertight=true non_manifold_edges=0" in line for line in part_lines)
