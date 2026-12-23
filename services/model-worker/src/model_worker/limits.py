"""Runs a program with limits the system enforces even if the worker dies. Standard library only.

    python -I limits.py <cpu seconds> <bytes per file> <program> <arguments…>

It replaces itself with the program, so there is no shell and the process id stays the same."""

from __future__ import annotations

import os
import resource
import sys


def _limit(kind: int, value: int, margin: int = 0) -> None:
    _, hard = resource.getrlimit(kind)
    most = value + margin if hard == resource.RLIM_INFINITY else min(value + margin, hard)
    resource.setrlimit(kind, (min(value, most), most))


if __name__ == "__main__":
    _limit(resource.RLIMIT_CORE, 0)
    _limit(resource.RLIMIT_CPU, int(sys.argv[1]), margin=5)
    _limit(resource.RLIMIT_FSIZE, int(sys.argv[2]))
    # The arguments come from process.py, never from a file or from the network.
    os.execv(sys.argv[3], sys.argv[3:])  # nosemgrep: dangerous-os-exec-tainted-env-args
