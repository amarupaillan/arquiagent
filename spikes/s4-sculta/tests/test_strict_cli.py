"""The build must fail loudly: a broken or missing CLI is an error, never a skip.

These tests use fake binaries and do not need the real Sculta CLI.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from s4_sculta.build import SculptaError, build_scene

PLAN_PATH = Path(__file__).resolve().parents[1] / "plan.json"


def _fake_cli(tmp_path: Path, eval_exit: int) -> tuple[Path, Path]:
    """Fake CLI that logs each invocation's argv (one arg per line, '----' between calls).

    --version succeeds. Every other subcommand exits with eval_exit and prints nothing to stdout.
    """
    log = tmp_path / "argv.log"
    fake = tmp_path / "fake-sculta"
    fake.write_text(
        "#!/bin/sh\n"
        f'for a in "$@"; do printf \'%s\\n\' "$a" >> "{log}"; done\n'
        f'echo "----" >> "{log}"\n'
        'if [ "$1" = "--version" ]; then echo "fake 0.0.0"; exit 0; fi\n'
        'echo "strict: NM>0" >&2\n'
        f"exit {eval_exit}\n",
        encoding="utf-8",
    )
    fake.chmod(0o755)
    return fake, log


def _invocations(log: Path) -> list[list[str]]:
    calls: list[list[str]] = []
    current: list[str] = []
    for line in log.read_text(encoding="utf-8").splitlines():
        if line == "----":
            calls.append(current)
            current = []
        else:
            current.append(line)
    return calls


def _eval_invocation(log: Path) -> list[str]:
    evals = [call for call in _invocations(log) if call[:1] == ["eval"]]
    assert len(evals) == 1, f"expected one eval invocation, got {_invocations(log)}"
    return evals[0]


def test_eval_is_invoked_with_strict_flag(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake, log = _fake_cli(tmp_path, eval_exit=0)
    monkeypatch.setenv("SCULTA_BIN", str(fake))
    # The fake prints no JSON, so the build fails after eval ran. We only check the argv here.
    with pytest.raises(SculptaError, match="not JSON"):
        build_scene(PLAN_PATH, tmp_path / "out")
    args = _eval_invocation(log)
    assert args[:2] == ["eval", "--strict"]
    assert "--scene" in args and "--json" in args
    assert args[args.index("--unit") + 1] == "mm"


def test_build_raises_when_strict_eval_exits_non_zero(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake, log = _fake_cli(tmp_path, eval_exit=1)
    monkeypatch.setenv("SCULTA_BIN", str(fake))
    with pytest.raises(SculptaError, match="eval --strict exited 1"):
        build_scene(PLAN_PATH, tmp_path / "out")
    assert _eval_invocation(log)[:2] == ["eval", "--strict"]


def test_build_raises_when_strict_check_reports_exit_3(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Exit code 3 is the CLI's code for a failed --strict manifold check.
    fake, log = _fake_cli(tmp_path, eval_exit=3)
    monkeypatch.setenv("SCULTA_BIN", str(fake))
    with pytest.raises(SculptaError, match="eval --strict exited 3"):
        build_scene(PLAN_PATH, tmp_path / "out")
    assert _eval_invocation(log)[:2] == ["eval", "--strict"]


def test_build_raises_when_version_probe_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SCULTA_BIN", "/usr/bin/false")  # fails on --version, before any eval
    with pytest.raises(SculptaError, match="--version"):
        build_scene(PLAN_PATH, tmp_path)


def test_build_raises_when_binary_is_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SCULTA_BIN", str(tmp_path / "no-such-sculta"))
    with pytest.raises((SculptaError, FileNotFoundError, OSError)):
        build_scene(PLAN_PATH, tmp_path)
