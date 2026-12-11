"""Importación de PDF en un subproceso con tiempo y memoria limitados (D30, D35).

Un PDF es entrada no confiable: el análisis corre fuera del proceso del worker, con un entorno
mínimo (sin `DATABASE_URL` ni claves). Si tarda más de `PDF_TIMEOUT_S` se mata el grupo de
procesos con SIGKILL. La memoria la limita `bootstrap.py` (`RLIMIT_AS` en Linux y un vigía de
memoria residente en todas las plataformas) antes de ejecutar `child.py`; no se usa `preexec_fn`,
que no es seguro con los hilos del worker."""

from __future__ import annotations

import base64
import json
import os
import signal
import subprocess
import sys
from pathlib import Path

from cad_worker.pdf_import.bootstrap import MEMORY_EXIT_CODE
from cad_worker.pdf_import.extract import check_input
from cad_worker.pdf_import.propose import ImportResult
from cad_worker.pdf_import.scale import Calibration

PDF_TIMEOUT_S = 120.0
PDF_MEMORY_BYTES = 1536 * 1024 * 1024
BOOTSTRAP_SCRIPT = Path(__file__).with_name("bootstrap.py")
CHILD_SCRIPT = Path(__file__).with_name("child.py")


def _child_env() -> dict[str, str]:
    """Entorno del hijo: nada del worker. Un solo hilo para BLAS y OpenMP (numpy, vía shapely):
    el análisis es secuencial y cada hilo reserva memoria virtual que cuenta para `RLIMIT_AS`."""
    return {
        "PATH": os.defpath,
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
    }


def run_sandboxed(script: Path, payload: bytes, *, timeout_s: float, memory_bytes: int) -> bytes:
    """Ejecuta `script` con `payload` por stdin y devuelve su stdout. Lanza ValueError con el
    motivo si expira el tiempo, si se supera la memoria, si el proceso falla o si el script
    responde `ok: false`."""
    argv = [sys.executable, "-I", str(BOOTSTRAP_SCRIPT), str(memory_bytes), str(script)]
    proc = subprocess.Popen(
        argv,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=_child_env(),
        start_new_session=True,
    )
    try:
        out, err = proc.communicate(payload, timeout=timeout_s)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass  # terminó justo antes del corte
        proc.communicate()
        raise ValueError(f"la importación del PDF superó {timeout_s:g} s y se cortó") from None
    if proc.returncode == 0:
        return out
    if proc.returncode == MEMORY_EXIT_CODE:
        raise ValueError(
            f"la importación del PDF superó el límite de memoria "
            f"({memory_bytes // (1024 * 1024)} MiB) y se cortó"
        )
    if proc.returncode == 2:
        message = _error_message(out)
        if message is not None:
            raise ValueError(message)
    if proc.returncode < 0:
        raise ValueError(f"la importación del PDF terminó por la señal {-proc.returncode}")
    detail = _last_line(err)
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
    try:
        body = json.loads(out)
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
