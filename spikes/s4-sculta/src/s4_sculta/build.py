"""Runs the Sculta CLI as a separate process (GPL-3.0: never linked into our code).

The binary is taken from the SCULTA_BIN environment variable, or from PATH as `sculta`.
A non-zero exit code or a report with ok != true raises SculptaError, so callers fail loudly.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from s4_sculta.pipe import build_pipe
from s4_sculta.plan import load_plan


class SculptaError(RuntimeError):
    """The Sculta CLI failed or reported a non-manifold / invalid scene."""


@dataclass(frozen=True)
class BuildResult:
    glb_path: Path
    png_path: Path
    script_path: Path
    report: dict[str, Any]
    wall_seconds: float
    cli_version: str
    argv: tuple[str, ...]  # the exact argv executed (absolute binary path, relative file names)


def sculta_binary() -> str:
    explicit = os.environ.get("SCULTA_BIN")
    if explicit:
        return explicit
    found = shutil.which("sculta")
    if found is None:
        raise SculptaError("sculta not found: set SCULTA_BIN or put the binary on PATH")
    return found


SCULTA_COMMIT = "739a894047181249f900253cc953dec98a517fd4"


def strict_eval_command(binary: str, script: str, glb: str, png: str) -> list[str]:
    """The exact `sculta eval --strict ...` argv. File names are relative to the working dir."""
    return [
        binary,
        "eval",
        "--strict",
        "--scene",
        "--unit",
        "mm",
        "--pivot",
        "origin",
        "--json",
        "--out",
        glb,
        "--render",
        png,
        "--view",
        "quad",
        script,
    ]


def build_scene(plan_path: Path, out_dir: Path) -> BuildResult:
    """Generate Sculta-Pipe from plan.json and export scene.glb + preview.png with --strict."""
    out_dir.mkdir(parents=True, exist_ok=True)
    plan = load_plan(plan_path)
    script_path = out_dir / "scene.sculta"
    script_path.write_text(build_pipe(plan), encoding="utf-8")
    glb_path = out_dir / "scene.glb"
    png_path = out_dir / "preview.png"
    binary = sculta_binary()

    version_proc = subprocess.run(
        [binary, "--version"], capture_output=True, text=True, check=False
    )
    if version_proc.returncode != 0:
        raise SculptaError(f"'{binary} --version' exited {version_proc.returncode}")
    version = version_proc.stdout.strip()

    cmd = strict_eval_command(binary, script_path.name, glb_path.name, png_path.name)
    started = time.perf_counter()
    proc = subprocess.run(cmd, cwd=out_dir, capture_output=True, text=True, check=False)
    elapsed = time.perf_counter() - started
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout).strip().splitlines()[-3:]
        raise SculptaError(f"sculta eval --strict exited {proc.returncode}: {' | '.join(tail)}")
    try:
        report = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise SculptaError(f"sculta --json output is not JSON: {exc}") from exc
    if report.get("ok") is not True:
        raise SculptaError("sculta report says ok != true")
    (out_dir / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return BuildResult(glb_path, png_path, script_path, report, elapsed, version, tuple(cmd))
