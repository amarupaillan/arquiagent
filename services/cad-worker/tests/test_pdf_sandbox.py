"""Importación de PDF en subproceso acotado (D30, D35): tiempo, memoria, tamaño y mensajes."""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import pytest
from cad_worker.pdf_import import child, extract, import_pdf, sandbox
from cad_worker.pdf_import.bootstrap import MEMORY_EXIT_CODE
from cad_worker.pdf_import.sandbox import (
    BOOTSTRAP_SCRIPT,
    CHILD_SCRIPT,
    PDF_TIMEOUT_S,
    import_pdf_sandboxed,
    run_sandboxed,
)

from tests.pdf_fixtures import kitchen_plan, write_content_pdf, write_scan_pdf, write_vector_pdf

MIB = 1024 * 1024


def _script(tmp_path: Path, body: str) -> Path:
    path = tmp_path / "script.py"
    path.write_text(body, encoding="utf-8")
    return path


def test_sandboxed_import_matches_in_process(tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "cocina.pdf", plan)
    inproc = import_pdf(pdf).document
    result = import_pdf_sandboxed(pdf)
    assert result.document == inproc
    assert result.png is None


def test_sandboxed_scan_returns_png_bytes(tmp_path: Path) -> None:
    pdf = write_scan_pdf(tmp_path / "escaneo.pdf")
    result = import_pdf_sandboxed(pdf)
    assert result.document["mode"] == "scan"
    assert result.png is not None and result.png.startswith(b"\x89PNG")


def test_sandbox_reports_unreadable_pdf_as_value_error(tmp_path: Path) -> None:
    bad = tmp_path / "roto.pdf"
    bad.write_bytes(b"esto no es un PDF")
    with pytest.raises(ValueError, match="no es un PDF legible"):
        import_pdf_sandboxed(bad)


def test_oversize_file_is_rejected_before_spawning(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "grande.pdf", plan)
    monkeypatch.setattr(extract, "MAX_FILE_BYTES", 100)

    def no_spawn(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("no debe lanzar subproceso para un archivo demasiado grande")

    monkeypatch.setattr(subprocess, "Popen", no_spawn)
    with pytest.raises(ValueError, match="PDF demasiado grande"):
        import_pdf_sandboxed(pdf)


def test_timeout_kills_the_child_and_says_so(tmp_path: Path) -> None:
    script = _script(tmp_path, "import time\ntime.sleep(60)\n")
    with pytest.raises(ValueError, match="superó 0.5 s y se cortó"):
        run_sandboxed(script, b"", timeout_s=0.5, memory_bytes=512 * MIB)


def test_child_failure_without_json_reports_exit_code(tmp_path: Path) -> None:
    script = _script(tmp_path, "import sys\nsys.stderr.write('boom\\n')\nsys.exit(1)\n")
    with pytest.raises(ValueError, match="código 1: boom"):
        run_sandboxed(script, b"", timeout_s=30, memory_bytes=512 * MIB)


def test_memory_limit_is_enforced(tmp_path: Path) -> None:
    """En todas las plataformas: Linux corta la reserva (RLIMIT_AS) y macOS, donde hoy corren los
    workers (D46), la corta el vigía de memoria residente. Un resultado escrito no se acepta."""
    script = _script(tmp_path, "data = b'\\x01' * (400 * 1024 * 1024)\nprint('ok')\n")
    with pytest.raises(ValueError, match="superó el límite de memoria"):
        run_sandboxed(script, b"", timeout_s=30, memory_bytes=256 * MIB)


def test_memory_watchdog_stops_a_child_that_keeps_running(tmp_path: Path) -> None:
    """El corte por memoria llega antes que el de tiempo: el hijo no sigue vivo con la memoria."""
    script = _script(
        tmp_path, "import time\ndata = b'\\x01' * (400 * 1024 * 1024)\ntime.sleep(60)\n"
    )
    with pytest.raises(ValueError, match="superó el límite de memoria"):
        run_sandboxed(script, b"", timeout_s=20, memory_bytes=256 * MIB)


def test_child_does_not_inherit_worker_environment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """El hijo analiza entrada no confiable: no recibe DATABASE_URL ni claves del worker."""
    monkeypatch.setenv("DATABASE_URL", "postgres://worker:secreto@db/arquiagent")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "secreto")
    script = _script(
        tmp_path, "import json, os, sys\nsys.stdout.write(json.dumps(dict(os.environ)))\n"
    )
    env = json.loads(run_sandboxed(script, b"", timeout_s=30, memory_bytes=512 * MIB))
    assert "DATABASE_URL" not in env
    assert "SUPABASE_SERVICE_ROLE_KEY" not in env
    assert not any("secreto" in value for value in env.values())
    assert env["OPENBLAS_NUM_THREADS"] == "1"


def test_non_pdf_file_is_rejected_before_spawning(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = tmp_path / "foto.pdf"
    fake.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)

    def no_spawn(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("no debe lanzar subproceso para un archivo que no es PDF")

    monkeypatch.setattr(subprocess, "Popen", no_spawn)
    with pytest.raises(ValueError, match="falta la cabecera"):
        import_pdf_sandboxed(fake)


def test_output_over_the_cap_is_cut_without_buffering_it(tmp_path: Path) -> None:
    """El worker no acumula una respuesta sin tope: pasado el límite corta al hijo y lo dice."""
    script = _script(
        tmp_path,
        "import sys, time\n"
        "for _ in range(64):\n"
        "    sys.stdout.buffer.write(b'x' * 65536)\n"
        "sys.stdout.buffer.flush()\n"
        "time.sleep(60)\n",
    )
    start = time.monotonic()
    with pytest.raises(ValueError, match="devolvió más de 1 MiB y se cortó"):
        run_sandboxed(script, b"", timeout_s=30, memory_bytes=512 * MIB, max_output_bytes=MIB)
    assert time.monotonic() - start < 15


def test_stderr_keeps_only_a_bounded_tail(tmp_path: Path) -> None:
    """Un hijo que inunda stderr no llena la memoria del worker: se guarda solo el final."""
    flood = tmp_path / "stderr.bin"
    flood.write_bytes(b"aviso\n" * (1024 * 1024) + b"motivo final\n")
    tail = bytearray()
    with flood.open("rb") as fh:
        sandbox._read_tail(fh, 4096, tail)
    assert len(tail) <= 4096
    assert tail.endswith(b"motivo final\n")


def test_stderr_flood_still_reports_the_last_line(tmp_path: Path) -> None:
    script = _script(
        tmp_path,
        "import sys\n"
        "for _ in range(20000):\n"
        "    sys.stderr.write('aviso ' * 100 + '\\n')\n"
        "sys.stderr.write('motivo final\\n')\n"
        "sys.exit(1)\n",
    )
    with pytest.raises(ValueError, match="código 1: motivo final"):
        run_sandboxed(script, b"", timeout_s=30, memory_bytes=512 * MIB)


def test_child_does_not_echo_parser_warnings(tmp_path: Path) -> None:
    """pdfminer escribe un aviso por cada operador mal formado: un PDF de pocos KB comprimido
    puede producir GB en stderr. El hijo los calla; el motivo de un rechazo va en el JSON."""
    pdf = write_content_pdf(tmp_path / "avisos.pdf", b"/A g\n" * 2000)
    payload = json.dumps({"path": str(pdf), "page": 0, "calibration": None}).encode("utf-8")
    proc = subprocess.run(
        [sys.executable, "-I", str(BOOTSTRAP_SCRIPT), str(512 * MIB), "60", str(CHILD_SCRIPT)],
        input=payload,
        capture_output=True,
        env={"PATH": os.defpath},
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr[-500:]
    assert proc.stderr == b""


@pytest.mark.skipif(sys.platform != "darwin", reason="phys_footprint solo existe en macOS")
def test_macos_limit_counts_own_memory_not_resident_pages(tmp_path: Path) -> None:
    """En macOS el tope se mide con `phys_footprint` (la memoria propia del hijo, comprimida
    incluida), no con la residente. La residente no ve lo comprimido: con ella, un hijo llegó a
    2,6 GB con 639 MiB residentes. Sin privilegios no se puede forzar la compresión en una
    prueba; esta fija la medida por el otro lado: las páginas de un archivo mapeado y leído son
    residentes pero no son memoria del hijo. Con `ru_maxrss`, este hijo se cortaba."""
    data = tmp_path / "mapeado.bin"
    chunk = b"\x01" * MIB
    with data.open("wb") as fh:
        for _ in range(300):
            fh.write(chunk)
    script = _script(
        tmp_path,
        "import mmap, sys\n"
        "with open(sys.stdin.read(), 'rb') as fh:\n"
        "    m = mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ)\n"
        "    total = sum(m[i] for i in range(0, len(m), 4096))\n"
        "sys.stdout.write(str(total))\n",
    )
    out = run_sandboxed(script, str(data).encode(), timeout_s=60, memory_bytes=256 * MIB)
    assert int(out) == 300 * MIB // 4096


def test_memory_watchdog_fails_closed_when_it_cannot_measure(tmp_path: Path) -> None:
    """Si la medición falla a mitad de camino, el vigía corta al hijo; no muere callado dejándolo
    sin límite de memoria."""
    script = _script(
        tmp_path,
        "import importlib.util, time\n"
        f"spec = importlib.util.spec_from_file_location('boot', {str(BOOTSTRAP_SCRIPT)!r})\n"
        "boot = importlib.util.module_from_spec(spec)\n"
        "spec.loader.exec_module(boot)\n"
        "calls = []\n"
        "def flaky():\n"
        "    calls.append(1)\n"
        "    if len(calls) > 1:\n"
        "        raise OSError('sin medición')\n"
        "    return 0\n"
        "boot.peak_memory_bytes = flaky\n"
        "boot.apply_memory_limit(1 << 40)\n"
        "time.sleep(5)\n",
    )
    proc = subprocess.run(
        [sys.executable, "-I", str(script)],
        capture_output=True,
        env={"PATH": os.defpath},
        timeout=60,
        check=False,
    )
    assert proc.returncode == MEMORY_EXIT_CODE, proc.stderr[-300:]
    assert b"no se pudo medir la memoria" in proc.stderr


def test_child_cpu_time_is_capped_without_the_worker(tmp_path: Path) -> None:
    """Si el worker muere (por ejemplo con SIGTERM), nadie corta al hijo por tiempo: lo hace el
    núcleo con RLIMIT_CPU, que fija `bootstrap.py`."""
    script = _script(tmp_path, "while True:\n    pass\n")
    proc = subprocess.run(
        [sys.executable, "-I", str(BOOTSTRAP_SCRIPT), str(512 * MIB), "1", str(script)],
        capture_output=True,
        env={"PATH": os.defpath},
        timeout=60,
        check=False,
    )
    assert proc.returncode in (-signal.SIGXCPU, -signal.SIGKILL), proc.stderr[-300:]


def test_sandbox_caps_cpu_time_from_the_timeout_and_disables_core_dumps(tmp_path: Path) -> None:
    script = _script(
        tmp_path,
        "import json, resource, sys\n"
        "cpu = resource.getrlimit(resource.RLIMIT_CPU)\n"
        "core = resource.getrlimit(resource.RLIMIT_CORE)\n"
        "sys.stdout.write(json.dumps([cpu[0], core[0], core[1]]))\n",
    )
    cpu_soft, core_soft, core_hard = json.loads(
        run_sandboxed(script, b"", timeout_s=30, memory_bytes=512 * MIB)
    )
    assert cpu_soft == 30 + sandbox.CPU_MARGIN_S
    assert core_soft == core_hard == 0


def test_child_refuses_to_emit_non_finite_numbers() -> None:
    """JSON estricto: `NaN` o `Infinity` en la propuesta no los lee ni el worker ni la app."""
    with pytest.raises(ValueError, match="no finitos"):
        child.encode({"ok": True, "document": {"x": float("nan")}, "png_b64": None})


def test_worker_rejects_non_finite_numbers_in_the_response() -> None:
    with pytest.raises(ValueError, match="no finitos"):
        sandbox.parse_response(b'{"ok": true, "document": {"x": Infinity}, "png_b64": null}')


def test_default_limits_follow_d35() -> None:
    assert PDF_TIMEOUT_S == 120.0
    assert extract.MAX_FILE_BYTES == 50 * MIB
    assert extract.MAX_ENTITIES == 200_000


@pytest.mark.skipif(sys.platform != "linux", reason="RLIMIT_AS solo se aplica en Linux")
def test_bootstrap_applies_the_memory_limit(tmp_path: Path) -> None:
    script = _script(
        tmp_path,
        "import resource, sys\nsoft, _ = resource.getrlimit(resource.RLIMIT_AS)\n"
        "sys.stdout.write(str(soft))\n",
    )
    out = run_sandboxed(script, b"", timeout_s=30, memory_bytes=300 * MIB)
    assert int(out) == 300 * MIB


def test_run_sandboxed_returns_stdout(tmp_path: Path) -> None:
    script = _script(tmp_path, "import sys\nsys.stdout.write(sys.stdin.read().upper())\n")
    assert run_sandboxed(script, b"hola", timeout_s=30, memory_bytes=512 * MIB) == b"HOLA"


def test_timeout_kills_the_child_with_sigkill(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """El corte termina el proceso con SIGKILL (no queda un hijo vivo)."""
    script = _script(tmp_path, "import time\ntime.sleep(60)\n")
    original = subprocess.Popen
    procs: list[subprocess.Popen[Any]] = []

    def capture(*args: Any, **kwargs: Any) -> subprocess.Popen[Any]:
        proc = original(*args, **kwargs)
        procs.append(proc)
        return proc

    monkeypatch.setattr(subprocess, "Popen", capture)
    with pytest.raises(ValueError, match="se cortó"):
        run_sandboxed(script, b"", timeout_s=0.5, memory_bytes=512 * MIB)
    assert len(procs) == 1
    assert procs[0].returncode == -signal.SIGKILL
