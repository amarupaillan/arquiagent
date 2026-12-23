"""Nothing of a client stays on the disk, however the worker ends. With real processes."""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from files import fill, jpeg
from model_worker.__main__ import main
from model_worker.workspace import ROOT, clean_leftovers, workspace
from models import fake_python
from rooms import RECT, photograph

SCENE = photograph(RECT)
SLEEP = "import os, time; (HERE / 'pid').write_text(str(os.getpid())); time.sleep(60)"


def alive(pid: int) -> bool:
    """A dead one that nobody has collected yet does not count."""
    state = subprocess.run(
        ["/bin/ps", "-o", "state=", "-p", str(pid)], capture_output=True, text=True, check=False
    ).stdout.strip()
    return bool(state) and not state.startswith("Z")


def dies(pid: int) -> bool:
    for _ in range(50):
        if not alive(pid):
            return True
        time.sleep(0.1)
    return False


@pytest.fixture(autouse=True)
def same_answer_to_signals() -> Iterator[None]:
    """`main` decides what SIGTERM does to this process."""
    before = signal.getsignal(signal.SIGTERM)
    yield
    signal.signal(signal.SIGTERM, before)


@pytest.fixture
def temporary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "tmp"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


@pytest.fixture
def working(tmp_path: Path, temporary: Path) -> Iterator[tuple[subprocess.Popen[bytes], int]]:
    """A worker in the middle of a scan, and the program it is waiting for."""
    view = SCENE.views[0]
    photos = fill(
        tmp_path / "in", [v.file for v in SCENE.views], jpeg(view.width_px, view.height_px)
    )
    python = fake_python(tmp_path / "fake", [SCENE], body=SLEEP)
    worker = subprocess.Popen(
        [sys.executable, "-m", "model_worker", "reconstruct", str(photos), str(tmp_path / "o")],
        env={**os.environ, "TMPDIR": str(temporary), "SCAN_COLMAP_PYTHON": str(python)},
    )
    written = tmp_path / "fake" / "pid"
    for _ in range(300):
        if written.exists() and written.read_text():
            break
        time.sleep(0.1)
    child = int(written.read_text())
    yield worker, child
    worker.kill()
    worker.wait()
    if alive(child):
        os.kill(child, signal.SIGKILL)


def test_asked_to_stop_it_leaves_nothing(
    working: tuple[subprocess.Popen[bytes], int], temporary: Path
) -> None:
    worker, child = working
    assert alive(child) and list((temporary / ROOT).iterdir())
    worker.send_signal(signal.SIGTERM)
    assert worker.wait(20) == 128 + signal.SIGTERM
    assert dies(child)
    assert list((temporary / ROOT).iterdir()) == []


def test_the_next_one_cleans_after_one_that_was_killed(
    working: tuple[subprocess.Popen[bytes], int], temporary: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    worker, child = working
    assert clean_leftovers() == 0  # it is still working
    assert alive(child)
    worker.kill()
    worker.wait()
    assert alive(child) and list((temporary / ROOT).iterdir())
    for name in ("DATABASE_URL", "SCAN_STORAGE_URL"):
        monkeypatch.delenv(name, raising=False)
    assert main(["once"]) == 2  # there is no database here, and it cleans before noticing
    assert dies(child)
    assert list((temporary / ROOT).iterdir()) == []


def test_what_is_not_clearly_its_own_stays(temporary: Path, tmp_path: Path) -> None:
    with workspace() as mine:
        (mine / "photo.jpg").write_bytes(b"x")
        root = temporary / ROOT
        for name in ("work-abcdefgh", "somebody", "scan-abcdefgh"):
            (root / name).mkdir()
        (root / "somebody" / ".lock").touch()  # a lock, and not the name
        outside = tmp_path / "outside"
        outside.mkdir()
        (outside / ".lock").touch()
        (root / "work-aaaaaaaa").symlink_to(outside)
        (temporary / "work-bbbbbbbb").mkdir()
        assert clean_leftovers() == 0
        assert (mine / "photo.jpg").exists()
    assert not mine.exists()
    left = {"work-abcdefgh", "somebody", "scan-abcdefgh", "work-aaaaaaaa"}
    assert {p.name for p in root.iterdir()} == left
    assert (outside / ".lock").exists() and (temporary / "work-bbbbbbbb").exists()


def test_a_folder_others_can_open_is_not_used(temporary: Path) -> None:
    (temporary / ROOT).mkdir(mode=0o755)
    (temporary / ROOT).chmod(0o755)
    with pytest.raises(PermissionError), workspace():
        pass
