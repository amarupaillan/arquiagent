"""Cancelar justo mientras se lanza el proceso aislado no puede dejarlo vivo."""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from cad_worker.pdf_import import sandbox


@pytest.fixture
def cancels_like_the_app() -> Iterator[None]:
    """El manejador que ponen los `__main__` al partir."""
    before = signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    yield
    signal.signal(signal.SIGTERM, before)


def _script(tmp_path: Path, body: str) -> Path:
    path = tmp_path / "child.py"
    path.write_text(body)
    return path


@pytest.mark.usefixtures("cancels_like_the_app")
@pytest.mark.parametrize("number", [signal.SIGTERM, signal.SIGINT])
def test_a_signal_right_after_launching_still_kills_the_child(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, number: signal.Signals
) -> None:
    started: list[int] = []

    class Interrupted(subprocess.Popen):  # type: ignore[type-arg]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            started.append(self.pid)
            signal.raise_signal(number)

    monkeypatch.setattr(subprocess, "Popen", Interrupted)
    before = signal.getsignal(number)
    script = _script(tmp_path, "import time\ntime.sleep(60)\n")
    with pytest.raises(SystemExit if number == signal.SIGTERM else KeyboardInterrupt):
        sandbox.run_sandboxed(script, b"", timeout_s=30, memory_bytes=sandbox.PDF_MEMORY_BYTES)
    assert signal.getsignal(number) is before
    with pytest.raises(ProcessLookupError):
        os.kill(started[0], 0)


@pytest.mark.usefixtures("cancels_like_the_app")
def test_the_child_still_takes_sigterm(tmp_path: Path) -> None:
    """Retener la señal en el padre no se le pega al hijo."""
    script = _script(
        tmp_path,
        "import signal\n"
        "held = signal.pthread_sigmask(signal.SIG_BLOCK, [])\n"
        "print(signal.SIGTERM in held, signal.getsignal(signal.SIGTERM) == signal.SIG_DFL)\n",
    )
    out = sandbox.run_sandboxed(script, b"", timeout_s=30, memory_bytes=sandbox.PDF_MEMORY_BYTES)
    assert out.split() == [b"False", b"True"]


def test_it_also_runs_outside_the_main_thread(tmp_path: Path) -> None:
    script = _script(tmp_path, "print('listo')\n")
    got: list[bytes] = []
    thread = threading.Thread(
        target=lambda: got.append(
            sandbox.run_sandboxed(script, b"", timeout_s=30, memory_bytes=sandbox.PDF_MEMORY_BYTES)
        )
    )
    thread.start()
    thread.join(60)
    assert got == [b"listo\n"]
