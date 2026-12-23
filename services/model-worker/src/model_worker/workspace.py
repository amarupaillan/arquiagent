"""The folders where the photos of a client pass through. Each one is deleted when its work ends;
if the worker was killed, the next one to start deletes it, and stops what was still running there.

All of them are inside one folder that only this program uses. A lock says that its owner is alive:
the system lets it go when the process dies, however it dies."""

from __future__ import annotations

import contextlib
import fcntl
import os
import re
import shutil
import signal
import stat
import subprocess
import tempfile
from collections.abc import Iterator
from pathlib import Path

ROOT = "arquiagent-model-worker"
LOCK = ".lock"
_NAME = re.compile(r"work-[a-z0-9_]{8}")


def _root() -> Path:
    root = Path(tempfile.gettempdir()).resolve() / ROOT
    root.mkdir(mode=0o700, exist_ok=True)
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise PermissionError(f"{root} belongs to somebody else")
    return root


@contextlib.contextmanager
def workspace() -> Iterator[Path]:
    """An empty folder that lasts as long as the `with`."""
    folder = Path(tempfile.mkdtemp(prefix="work-", dir=_root()))
    with (folder / "new").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        # It only gets its name once it is taken: nobody finds a lock that looks abandoned.
        (folder / "new").rename(folder / LOCK)
        try:
            (folder / "files").mkdir()
            yield folder / "files"
        finally:
            # Asked to stop in the instant a program was starting, nobody else would stop it.
            _stop_programs(folder)
            shutil.rmtree(folder, ignore_errors=True)


def _stop_programs(folder: Path) -> None:
    """Programs started in this folder that nobody looks after: they carry it in their arguments
    and lead their own group."""
    try:
        listed = subprocess.run(
            ["/bin/ps", "-axww", "-o", "uid=,pid=,pgid=,command="],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=30,
            check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return  # the photos are deleted all the same
    for line in listed.stdout.splitlines():
        uid, pid, group, command = (*line.split(None, 3), "")[:4]
        if int(uid) == os.getuid() and pid == group and f"{folder}/" in command:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(int(group), signal.SIGKILL)


def clean_leftovers() -> int:
    """Deletes what dead workers left, and says how many folders there were."""
    count = 0
    for folder in _root().iterdir():
        path = folder / LOCK
        if not _NAME.fullmatch(folder.name) or folder.is_symlink() or not path.is_file():
            continue
        with path.open("r+") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue  # its owner is working
            _stop_programs(folder)
            shutil.rmtree(folder, ignore_errors=True)
            count += 1
    return count
