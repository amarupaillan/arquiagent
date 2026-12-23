"""Arranque del subproceso acotado (D30): fija los límites y ejecuta un script.

Uso: `python -I bootstrap.py <bytes> <segundos_cpu> <script>`. Corre antes de importar nada del
worker y solo usa la biblioteca estándar.

Memoria, en dos capas:

- Linux: `RLIMIT_AS` (blando y duro). La reserva que lo supera falla y Python lanza MemoryError.
- Todas las plataformas: un vigía revisa el pico de memoria cada 50 ms y otra vez al terminar el
  script. En macOS mide `phys_footprint` (`proc_pid_rusage`), la memoria propia del proceso con la
  comprimida incluida, que es lo que macOS cuenta. La memoria residente (`ru_maxrss`) no sirve
  allí: el compresor saca páginas de la residente y un hijo llegó a 2,6 GB con 639 MiB
  residentes. macOS no aplica `RLIMIT_AS`, así que el vigía es el límite real, y hoy los workers
  corren en el Mac (D46). En Linux el vigía mide `VmHWM`.

Tiempo de CPU: `RLIMIT_CPU` lo aplica el núcleo aunque el worker muera y nadie corte al hijo.
Volcados de memoria (core) apagados: el hijo analiza entrada no confiable.

Si se supera la memoria, el proceso sale con `MEMORY_EXIT_CODE` y el padre descarta su salida.
Si el vigía deja de poder medirla, sale igual: sin medición no hay límite (falla cerrado)."""

from __future__ import annotations

import ctypes
import os
import resource
import runpy
import sys
import threading
import time
from collections.abc import Callable
from typing import NoReturn

MEMORY_EXIT_CODE = 3
POLL_S = 0.05
CPU_HARD_MARGIN_S = 5  # entre SIGXCPU (blando) y SIGKILL (duro)

# `struct rusage_info_v4` de <sys/resource.h> en macOS: `ri_uuid` (16 bytes) y luego campos de
# 64 bits. Se lee en un búfer más grande que la estructura (296 bytes) por índice de campo.
_RUSAGE_INFO_V4 = 4
_RI_BUFFER_WORDS = 64
_RI_UUID_WORDS = 2
_RI_LIFETIME_MAX_PHYS_FOOTPRINT = _RI_UUID_WORDS + 28


def _rss_peak_bytes() -> int:
    """Pico de memoria residente. `ru_maxrss` no sirve: se hereda del que lo lanzó."""
    with open("/proc/self/status", encoding="ascii") as status:
        return next(int(line.split()[1]) * 1024 for line in status if line.startswith("VmHWM:"))


def _footprint_reader() -> Callable[[], int]:
    """Lector del pico de `phys_footprint` del proceso (macOS)."""
    libsystem = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
    proc_pid_rusage = libsystem.proc_pid_rusage
    proc_pid_rusage.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_uint64)]
    proc_pid_rusage.restype = ctypes.c_int
    pid = os.getpid()

    def footprint_peak_bytes() -> int:
        buf = (ctypes.c_uint64 * _RI_BUFFER_WORDS)()
        if proc_pid_rusage(pid, _RUSAGE_INFO_V4, buf) != 0:
            errno = ctypes.get_errno()
            raise OSError(errno, f"proc_pid_rusage falló: {os.strerror(errno)}")
        return int(buf[_RI_LIFETIME_MAX_PHYS_FOOTPRINT])

    return footprint_peak_bytes


peak_memory_bytes: Callable[[], int] = (
    _footprint_reader() if sys.platform == "darwin" else _rss_peak_bytes
)


def _exit_over_limit(reason: bytes = b"limite de memoria superado") -> NoReturn:
    os.write(2, reason + b"\n")
    os._exit(MEMORY_EXIT_CODE)


def _watch(limit: int) -> None:
    while True:
        try:
            over = peak_memory_bytes() > limit
        except Exception:  # un vigía muerto dejaría al hijo sin límite
            _exit_over_limit(b"no se pudo medir la memoria")
        if over:
            _exit_over_limit()
        time.sleep(POLL_S)


def apply_memory_limit(limit: int) -> None:
    """Fija `RLIMIT_AS` donde el núcleo lo aplica y arranca el vigía de memoria."""
    if limit <= 0:
        return
    peak_memory_bytes()  # si no se puede medir, falla aquí, antes de analizar nada
    if sys.platform.startswith("linux"):
        _soft, hard = resource.getrlimit(resource.RLIMIT_AS)
        cap = limit if hard == resource.RLIM_INFINITY else min(limit, hard)
        resource.setrlimit(resource.RLIMIT_AS, (cap, cap))
    threading.Thread(target=_watch, args=(limit,), name="vigia-memoria", daemon=True).start()


def _capped(value: int, hard: int) -> int:
    return value if hard == resource.RLIM_INFINITY else min(value, hard)


def apply_cpu_limit(seconds: int) -> None:
    """RLIMIT_CPU: SIGXCPU al pasar `seconds` de CPU y SIGKILL unos segundos después."""
    if seconds <= 0:
        return
    _soft, hard = resource.getrlimit(resource.RLIMIT_CPU)
    resource.setrlimit(
        resource.RLIMIT_CPU,
        (_capped(seconds, hard), _capped(seconds + CPU_HARD_MARGIN_S, hard)),
    )


def main(argv: list[str]) -> None:
    limit = int(argv[1])
    cpu_seconds = int(argv[2])
    script = argv[3]
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    apply_cpu_limit(cpu_seconds)
    apply_memory_limit(limit)
    sys.argv = [script]
    status: str | int | None = 0
    try:
        runpy.run_path(script, run_name="__main__")
    except SystemExit as exc:
        status = exc.code
    except MemoryError:
        _exit_over_limit()
    if limit > 0 and peak_memory_bytes() > limit:
        _exit_over_limit()
    sys.exit(status)


if __name__ == "__main__":
    main(sys.argv)
