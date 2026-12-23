"""The limits of a program that reads the photos. They run on macOS too (docs/LEARNINGS.md)."""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import pytest
from model_worker import process
from model_worker.process import MIB, Caps, ProgramError, run

CAPS = Caps(seconds=20, memory_bytes=300 * MIB)


def python(code: str) -> list[str]:
    return [sys.executable, "-I", "-c", code]


def failure(argv: list[str], folder: Path, caps: Caps = CAPS) -> ProgramError:
    with pytest.raises(ProgramError) as caught:
        run(argv, folder, caps)
    return caught.value


def test_it_returns_the_end_of_what_was_written(tmp_path: Path) -> None:
    text = run(python("print('x' * 100_000); print('the end')"), tmp_path, CAPS)
    assert text.endswith("the end\n")
    assert len(text) <= process.TAIL_BYTES


def test_arguments_never_reach_a_shell(tmp_path: Path) -> None:
    argument = "$(touch pwned); `touch pwned`"
    text = run([*python("import sys; print(sys.argv[1])"), argument], tmp_path, CAPS)
    assert text.strip() == argument
    assert not (tmp_path / "pwned").exists()


def test_the_environment_of_the_worker_stays_out(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgres://secret")
    text = run(python("import json, os; print(json.dumps(dict(os.environ)))"), tmp_path, CAPS)
    env = json.loads(text)
    assert "DATABASE_URL" not in env
    assert env["HOME"] == str(tmp_path)


def test_time_runs_out_and_everything_it_started_dies(tmp_path: Path) -> None:
    code = (
        "import subprocess, sys, time\n"
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])\n"
        "open('pid', 'w').write(str(p.pid)); time.sleep(60)"
    )
    start = time.monotonic()
    error = failure(python(code), tmp_path, Caps(seconds=2, memory_bytes=300 * MIB))
    assert error.reason == "time"
    assert time.monotonic() - start < 10
    gone(int((tmp_path / "pid").read_text()))


def gone(pid: int) -> None:
    for _ in range(50):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.1)
    pytest.fail("the grandchild is still alive")


def test_what_a_program_that_ended_well_left_behind_dies(tmp_path: Path) -> None:
    code = (
        "import subprocess, sys\n"
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])\n"
        "print(p.pid)"
    )
    start = time.monotonic()
    pid = int(run(python(code), tmp_path, CAPS))
    assert time.monotonic() - start < 4
    gone(pid)


@pytest.mark.parametrize("where", ["itself", "a child"])
def test_memory_runs_out(tmp_path: Path, where: str) -> None:
    code = "import time; b = bytearray(400 * 1024 * 1024); b[::4096] = b'x' * len(b[::4096]); "
    code += "time.sleep(20)"
    if where == "a child":
        code = f"import subprocess, sys; subprocess.run([sys.executable, '-c', {code!r}])"
    start = time.monotonic()
    assert failure(python(code), tmp_path).reason == "memory"
    assert time.monotonic() - start < 15


def test_without_a_measure_it_does_not_run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(_: int) -> int:
        raise OSError

    monkeypatch.setattr(process, "group_memory", broken)
    assert failure(python("import time; time.sleep(20)"), tmp_path).reason == "memory"


def test_endless_output_is_cut(tmp_path: Path) -> None:
    caps = Caps(seconds=20, memory_bytes=300 * MIB, output_bytes=MIB)
    error = failure(python("while True: print('x' * 1000)"), tmp_path, caps)
    assert error.reason == "output"
    assert len(error.tail) <= process.TAIL_BYTES


def test_a_huge_file_is_cut(tmp_path: Path) -> None:
    caps = Caps(seconds=20, memory_bytes=300 * MIB, file_bytes=MIB)
    error = failure(python("open('big', 'wb').write(bytes(3 * 1024 * 1024))"), tmp_path, caps)
    assert error.reason == "exit"
    assert (tmp_path / "big").stat().st_size <= MIB


def test_an_error_brings_its_last_words(tmp_path: Path) -> None:
    error = failure(python("raise SystemExit('no such thing')"), tmp_path)
    assert (error.reason, error.status) == ("exit", 1)
    assert "no such thing" in error.tail


@pytest.mark.parametrize("name", ["python3", "/nowhere/program"])
def test_a_program_that_is_not_there(tmp_path: Path, name: str) -> None:
    assert failure([name], tmp_path).reason == "not_found"
