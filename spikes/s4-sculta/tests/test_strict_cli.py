"""The build must fail loudly: a broken or missing CLI is an error, never a skip."""

from __future__ import annotations

from pathlib import Path

import pytest

from s4_sculta.build import SculptaError, build_scene

PLAN_PATH = Path(__file__).resolve().parents[1] / "plan.json"


def test_build_raises_when_cli_exits_non_zero(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # /usr/bin/false ignores its arguments and exits 1, like a strict failure would.
    monkeypatch.setenv("SCULTA_BIN", "/usr/bin/false")
    with pytest.raises(SculptaError):
        build_scene(PLAN_PATH, tmp_path)


def test_build_raises_when_binary_is_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SCULTA_BIN", str(tmp_path / "no-such-sculta"))
    with pytest.raises((SculptaError, FileNotFoundError, OSError)):
        build_scene(PLAN_PATH, tmp_path)


def test_build_raises_when_strict_eval_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Fake CLI: answers --version, then exits 3 for `eval`, the code the real CLI uses for a
    # failed --strict manifold check.
    fake = tmp_path / "fake-sculta"
    fake.write_text(
        '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "fake 0.0.0"; exit 0; fi\n'
        'echo "strict: NM>0" >&2\nexit 3\n',
        encoding="utf-8",
    )
    fake.chmod(0o755)
    monkeypatch.setenv("SCULTA_BIN", str(fake))
    with pytest.raises(SculptaError, match="exited 3"):
        build_scene(PLAN_PATH, tmp_path / "out")
