"""Shared fixtures. The scene is built once per session with the real Sculta CLI.

If the CLI is missing or fails --strict, the fixture raises and every dependent test errors.
Nothing here skips.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from s4_sculta.build import BuildResult, build_scene
from s4_sculta.plan import Plan, load_plan

SPIKE = Path(__file__).resolve().parents[1]
PLAN_PATH = SPIKE / "plan.json"
OUT_DIR = SPIKE / "out"


@pytest.fixture(scope="session")
def plan() -> Plan:
    return load_plan(PLAN_PATH)


@pytest.fixture(scope="session")
def built() -> BuildResult:
    return build_scene(PLAN_PATH, OUT_DIR)
