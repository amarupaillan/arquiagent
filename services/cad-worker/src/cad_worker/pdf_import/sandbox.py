"""Importación de PDF en un subproceso con tiempo y memoria limitados (D30, D35).

Un PDF es entrada no confiable: el análisis corre fuera del proceso del worker, con un entorno
mínimo (sin `DATABASE_URL` ni claves). Si tarda más de `PDF_TIMEOUT_S` se mata el grupo de
procesos con SIGKILL. `bootstrap.py` fija los límites antes de ejecutar `child.py`: memoria
(`RLIMIT_AS` en Linux y un vigía en todas las plataformas, con `phys_footprint` en macOS), tiempo
de CPU (`RLIMIT_CPU`, por si el worker muere y nadie corta al hijo) y sin volcados de memoria. No
se usa `preexec_fn`, que no es seguro con los hilos del worker.

El worker tampoco acumula sin tope lo que escribe el hijo: la respuesta (stdout) se corta en
`PDF_OUTPUT_BYTES` y de stderr se guarda solo el final (`STDERR_TAIL_BYTES`). Sin eso, un PDF
hostil pequeño que haga escribir avisos sin fin llenaría la memoria del worker, no la del hijo.

No es un aislamiento contra ejecución de código: el hijo corre con el mismo usuario del worker y
ve sus mismos archivos. Acota recursos, caídas y fugas de variables de entorno."""

from __future__ import annotations

import base64
import contextlib
import json
import math
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import IO

from cad_worker.pdf_import.bootstrap import MEMORY_EXIT_CODE
from cad_worker.pdf_import.extract import check_input
from cad_worker.pdf_import.propose import ImportResult
from cad_worker.pdf_import.scale import Calibration

MIB = 1024 * 1024
PDF_TIMEOUT_S = 120.0
PDF_MEMORY_BYTES = 1536 * MIB
# CPU del hijo: el tiempo de reloj más un margen. Solo actúa si el worker ya no corta al hijo.
CPU_MARGIN_S = 10
# Respuesta del hijo: el documento (acotado por las 200 000 entidades) y, en un escaneo, el PNG
# del fondo en base64. Un fondo que no cabe se rechaza con motivo en vez de llenar el worker.
PDF_OUTPUT_BYTES = 128 * MIB
STDERR_TAIL_BYTES = 64 * 1024
_READ_CHUNK = 64 * 1024
_THREAD_JOIN_S = 5.0
BOOTSTRAP_SCRIPT = Path(__file__).with_name("bootstrap.py")
CHILD_SCRIPT = Path(__file__).with_name("child.py")


class CutOff(ValueError):
    """Se cortó por tiempo, memoria o tamaño de la respuesta: el archivo puede estar sano."""


def _child_env() -> dict[str, str]:
    """Entorno del hijo: nada del worker. Un solo hilo para BLAS y OpenMP (numpy, vía shapely):
    el análisis es secuencial y cada hilo reserva memoria virtual que cuenta para `RLIMIT_AS`."""
    return {
        "PATH": os.defpath,
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
    }


def _read_capped(stream: IO[bytes], limit: int, sink: bytearray, overflow: threading.Event) -> None:
    """Copia `stream` en `sink` hasta `limit` bytes. Si se pasa, marca `overflow` y deja de leer:
    el hijo queda bloqueado al escribir hasta que el padre lo mata."""
    fd = stream.fileno()
    while chunk := os.read(fd, _READ_CHUNK):
        if len(sink) + len(chunk) > limit:
            overflow.set()
            return
        sink += chunk


def _read_tail(stream: IO[bytes], keep: int, sink: bytearray) -> None:
    """Lee `stream` hasta el final (el hijo nunca se bloquea) y guarda solo los últimos `keep`
    bytes en `sink`."""
    fd = stream.fileno()
    while chunk := os.read(fd, _READ_CHUNK):
        sink += chunk
        if len(sink) > keep:
            del sink[: len(sink) - keep]


def _kill_group(proc: subprocess.Popen[bytes]) -> None:
    """SIGKILL al grupo del hijo. Solo se llama antes de recogerlo con `wait`, así que su PID
    no puede haberse reutilizado."""
    with contextlib.suppress(ProcessLookupError):  # terminó justo antes del corte
        os.killpg(proc.pid, signal.SIGKILL)


def _feed(stream: IO[bytes], payload: bytes) -> None:
    """Escribe la petición y cierra stdin. Si el hijo ya murió, su código de salida explica por
    qué; el error de la tubería no."""
    with contextlib.suppress(BrokenPipeError):
        stream.write(payload)
    with contextlib.suppress(BrokenPipeError):
        stream.close()


def _start_thread(target: Callable[..., None], *args: object) -> threading.Thread:
    thread = threading.Thread(target=target, args=args, daemon=True)
    thread.start()
    return thread


def _hold_signals() -> Callable[[], None]:
    """Guarda SIGTERM y SIGINT hasta llamar lo devuelto, que los entrega. Así no interrumpen entre
    que el hijo parte y queda quien lo mata. Con una máscara no basta: otro hilo puede recibir la
    señal, y el hijo la heredaría. Fuera del hilo principal no hay nada que guardar: los
    manejadores de Python nunca interrumpen ahí."""
    if threading.current_thread() is not threading.main_thread():
        return lambda: None
    held: list[int] = []
    before: dict[int, Callable[..., object]] = {}
    for number in (signal.SIGINT, signal.SIGTERM):
        handler = signal.getsignal(number)
        if callable(handler):  # sin manejador de Python no hay excepción que retener
            before[number] = handler
            signal.signal(number, lambda got, _frame: held.append(got))

    def release() -> None:
        while before:
            signal.signal(*before.popitem())
        while held:
            signal.raise_signal(held.pop())

    return release


def run_sandboxed(
    script: Path,
    payload: bytes,
    *,
    timeout_s: float,
    memory_bytes: int,
    max_output_bytes: int = PDF_OUTPUT_BYTES,
) -> bytes:
    """Ejecuta `script` con `payload` por stdin y devuelve su stdout. Lanza ValueError con el
    motivo si expira el tiempo, si se supera la memoria o el tope de respuesta, si el proceso
    falla o si el script responde `ok: false`."""
    cpu_seconds = math.ceil(timeout_s) + CPU_MARGIN_S
    argv = [
        sys.executable,
        "-I",
        str(BOOTSTRAP_SCRIPT),
        str(memory_bytes),
        str(cpu_seconds),
        str(script),
    ]
    deadline = time.monotonic() + timeout_s
    out = bytearray()
    err = bytearray()
    overflow = threading.Event()
    started: list[tuple[threading.Thread, IO[bytes]]] = []
    release = _hold_signals()
    try:
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=_child_env(),
            start_new_session=True,
        )
    except BaseException:
        release()
        raise
    try:
        release()  # lo que llegó mientras partía: ya hay quien mate al hijo
        assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
        stdout_reader = _start_thread(_read_capped, proc.stdout, max_output_bytes, out, overflow)
        started.append((stdout_reader, proc.stdout))
        started.append(
            (_start_thread(_read_tail, proc.stderr, STDERR_TAIL_BYTES, err), proc.stderr)
        )
        started.append((_start_thread(_feed, proc.stdin, payload), proc.stdin))
        # El lector de stdout termina cuando el hijo cierra stdout (al salir) o al pasarse del tope.
        stdout_reader.join(max(deadline - time.monotonic(), 0.0))
        if overflow.is_set():
            raise CutOff(
                f"la importación del PDF devolvió más de {max_output_bytes // MIB} MiB y se cortó"
            )
        try:
            proc.wait(timeout=max(deadline - time.monotonic(), 0.0))
        except subprocess.TimeoutExpired:
            raise CutOff(f"la importación del PDF superó {timeout_s:g} s y se cortó") from None
    finally:
        release = _hold_signals()  # una segunda señal no puede cortar la limpieza a medias
        try:
            if proc.returncode is None:  # sigue vivo: tiempo, tope o una excepción en el worker
                _kill_group(proc)
                proc.wait()
            for thread, stream in started:
                thread.join(_THREAD_JOIN_S)
                if not thread.is_alive():
                    stream.close()
        finally:
            release()
    if proc.returncode == 0:
        return bytes(out)
    if proc.returncode == MEMORY_EXIT_CODE:
        raise CutOff(
            f"la importación del PDF superó el límite de memoria "
            f"({memory_bytes // MIB} MiB) y se cortó"
        )
    if proc.returncode == 2:
        message = _error_message(bytes(out))
        if message is not None:
            raise ValueError(message)
    if proc.returncode == -signal.SIGXCPU:
        raise CutOff(f"la importación del PDF superó {cpu_seconds} s de CPU y se cortó")
    if proc.returncode < 0:
        raise ValueError(f"la importación del PDF terminó por la señal {-proc.returncode}")
    detail = _last_line(bytes(err))
    raise ValueError(
        f"la importación del PDF falló sin resultado (código {proc.returncode}"
        + (f": {detail}" if detail else "")
        + ")"
    )


def _last_line(err: bytes) -> str:
    lines = [ln.strip() for ln in err.decode("utf-8", "replace").splitlines() if ln.strip()]
    return lines[-1][:200] if lines else ""


def _error_message(out: bytes) -> str | None:
    try:
        body = json.loads(out)
    except (ValueError, UnicodeDecodeError):
        return None
    if isinstance(body, dict) and body.get("ok") is False and isinstance(body.get("error"), str):
        return str(body["error"])
    return None


def _calibration_payload(calibration: Calibration | None) -> dict[str, object] | None:
    if calibration is None:
        return None
    return {
        "p1": [calibration.p1[0], calibration.p1[1]],
        "p2": [calibration.p2[0], calibration.p2[1]],
        "distance_mm": calibration.distance_mm,
    }


def import_pdf_sandboxed(
    path: Path,
    calibration: Calibration | None = None,
    page_index: int = 0,
    *,
    timeout_s: float = PDF_TIMEOUT_S,
    memory_bytes: int = PDF_MEMORY_BYTES,
) -> ImportResult:
    """Igual que `propose.import_pdf`, en un subproceso acotado. Rechaza antes de lanzarlo los
    archivos de más de 50 MB y los que no empiezan como PDF."""
    check_input(path)
    payload = json.dumps(
        {
            "path": str(path),
            "page": page_index,
            "calibration": _calibration_payload(calibration),
        }
    ).encode("utf-8")
    out = run_sandboxed(CHILD_SCRIPT, payload, timeout_s=timeout_s, memory_bytes=memory_bytes)
    return parse_response(out)


def _reject_constant(name: str) -> object:
    raise ValueError(f"la importación devolvió números no finitos ({name})")


def parse_response(out: bytes) -> ImportResult:
    """Respuesta del hijo como JSON estricto: sin `NaN` ni `Infinity`."""
    try:
        body = json.loads(out, parse_constant=_reject_constant)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ValueError(f"respuesta ilegible de la importación: {exc}") from exc
    if not isinstance(body, dict) or body.get("ok") is not True:
        raise ValueError("respuesta inesperada de la importación")
    document = body.get("document")
    if not isinstance(document, dict):
        raise ValueError("respuesta de la importación sin documento")
    png_b64 = body.get("png_b64")
    png = base64.b64decode(png_b64) if isinstance(png_b64, str) else None
    return ImportResult(document=document, png=png)
