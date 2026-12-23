"""Runs a program that reads the photos: no shell, nothing of the worker's environment, and limits
of time, memory, output and size of file.

The memory is the sum over the program and what it started, read from outside. On macOS that is
`phys_footprint`, which counts compressed memory; the resident size does not (docs/LEARNINGS.md).
If it cannot be measured, the program is killed: without a measure there is no limit."""

from __future__ import annotations

import contextlib
import ctypes
import math
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Literal

MIB = 1024 * 1024
TAIL_BYTES = 16 * 1024
OUTPUT_BYTES = 64 * MIB
FILE_BYTES = 4096 * MIB
_POLL_S = 0.1
_LIMITS = Path(__file__).with_name("limits.py")

# `struct rusage_info_v4` of <sys/resource.h>: a 16 byte uuid and then 64 bit fields.
_RUSAGE_INFO_V4 = 4
_RI_LIFETIME_MAX_PHYS_FOOTPRINT = 2 + 28
_MAX_PIDS = 4096


@dataclass(frozen=True)
class Caps:
    seconds: float
    memory_bytes: int
    threads: int = 2
    output_bytes: int = OUTPUT_BYTES
    file_bytes: int = FILE_BYTES


class ProgramError(Exception):
    """The program did not finish well. `tail` is the end of what it wrote."""

    def __init__(
        self,
        reason: Literal["not_found", "time", "memory", "output", "exit"],
        tail: str = "",
        status: int | None = None,
    ) -> None:
        super().__init__(f"{reason} (status {status}): {tail[-300:]}")
        self.reason = reason
        self.tail = tail
        self.status = status


def _mac_group_memory() -> Callable[[int], int]:
    system = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)

    def measure(group: int) -> int:
        pids = (ctypes.c_int * _MAX_PIDS)()
        count = system.proc_listpgrppids(group, pids, ctypes.sizeof(pids))
        if count <= 0:
            raise OSError("proc_listpgrppids")
        total = 0
        for pid in pids[:count]:
            usage = (ctypes.c_uint64 * 64)()
            if system.proc_pid_rusage(pid, _RUSAGE_INFO_V4, usage) == 0:
                total += int(usage[_RI_LIFETIME_MAX_PHYS_FOOTPRINT])
            elif pid == group:
                raise OSError("proc_pid_rusage")
        return total

    return measure


def _linux_group_memory(group: int) -> int:
    total = 0
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            # The name goes in brackets and may hold anything; the group is the third field after.
            if int((entry / "stat").read_text().rpartition(")")[2].split()[2]) != group:
                continue
            status = (entry / "status").read_text()
        except OSError:  # it ended meanwhile
            continue
        for line in status.splitlines():
            if line.startswith("VmHWM:"):
                total += int(line.split()[1]) * 1024
    if not total:
        raise OSError("/proc")
    return total


group_memory: Callable[[int], int] = (
    _mac_group_memory() if sys.platform == "darwin" else _linux_group_memory
)


def _drain(stream: IO[bytes], tail: bytearray, most: int, over: threading.Event) -> None:
    total = 0
    while chunk := os.read(stream.fileno(), 64 * 1024):
        total += len(chunk)
        tail += chunk
        del tail[:-TAIL_BYTES]
        if total > most:
            over.set()
            return


def _watch(
    process: subprocess.Popen[bytes], caps: Caps, over: threading.Event
) -> Literal["time", "memory", "output"] | None:
    """Why the program has to be killed, or None when it ended by itself."""
    end = time.monotonic() + caps.seconds
    while process.poll() is None:
        if over.is_set():
            return "output"
        if time.monotonic() > end:
            return "time"
        try:
            too_much = group_memory(process.pid) > caps.memory_bytes
        except OSError:
            too_much = process.poll() is None
        if too_much:
            return "memory"
        with contextlib.suppress(subprocess.TimeoutExpired):
            process.wait(_POLL_S)
    return "output" if over.is_set() else None


def run(argv: list[str], folder: Path, caps: Caps, env: Mapping[str, str] | None = None) -> str:
    """Runs `argv` inside `folder` and returns the end of what it wrote. Raises `ProgramError`.

    `env` is the little that a program needs of the outside, named one by one by who calls."""
    if not os.path.isabs(argv[0]) or not os.access(argv[0], os.X_OK):
        raise ProgramError("not_found", argv[0])
    cpu = math.ceil(caps.seconds * max(os.cpu_count() or 1, 1)) + 10
    threads = str(caps.threads)
    process = subprocess.Popen(
        [sys.executable, "-I", str(_LIMITS), str(cpu), str(caps.file_bytes), *argv],
        cwd=folder,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
        env={
            "PATH": os.defpath,
            "HOME": str(folder),
            "TMPDIR": str(folder),
            "OMP_NUM_THREADS": threads,
            "OPENBLAS_NUM_THREADS": threads,
            "PYTHONDONTWRITEBYTECODE": "1",
            **(env or {}),
        },
    )
    assert process.stdout is not None
    tail, over = bytearray(), threading.Event()
    reader = threading.Thread(
        target=_drain, args=(process.stdout, tail, caps.output_bytes, over), daemon=True
    )
    reader.start()
    reason: Literal["time", "memory", "output"] | None = None
    try:
        reason = _watch(process, caps, over)
    finally:
        # Also when it ended well: what it started and left behind goes with it.
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(process.pid, signal.SIGKILL)
        process.wait()
        reader.join(5)
        if not reader.is_alive():
            process.stdout.close()
    text = bytes(tail).decode("utf-8", "replace")
    if reason:
        raise ProgramError(reason, text, process.returncode)
    if process.returncode == -signal.SIGXCPU:
        raise ProgramError("time", text, process.returncode)
    if process.returncode:
        raise ProgramError("exit", text, process.returncode)
    return text
