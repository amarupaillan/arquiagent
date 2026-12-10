"""Prueba real del spike: CADCraft v0.21.0 sin interfaz. Requiere el binario verificado.

Se omite con mensaje claro si no está CADCRAFT_CLI. Si el binario existe pero su sha256
no coincide con el fijado, la prueba FALLA (no se omite): es una procedencia incorrecta.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from run_spike import CADCRAFT_CLI_SHA256, run, sha256_file

pytestmark = pytest.mark.spike

SPIKE_DIR = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def binary() -> Path:
    env = os.environ.get("CADCRAFT_CLI")
    if not env:
        pytest.skip("omitida: falta CADCRAFT_CLI (ruta al cadcraft-cli v0.21.0 verificado)")
    path = Path(env)
    if not path.is_file():
        pytest.skip(f"omitida: no existe el binario {path}")
    assert sha256_file(path) == CADCRAFT_CLI_SHA256, (
        "sha256 distinto del fijado: procedencia no verificada"
    )
    return path


def test_cadcraft_plant_roundtrip(binary: Path, tmp_path: Path) -> None:
    out = tmp_path / "run"
    report, cad, sealed = run(binary, out)

    # Lo escrito por CADCraft: contenido idéntico por entidad (unidades, capas, bloques incluidos).
    assert report.steps_ok == 39, report.steps_ok
    assert report.steps_ok == report.expected_steps
    assert report.step_errors == [], report.step_errors
    assert report.audit_cadcraft["fixes"] == 0, report.audit_cadcraft
    assert report.audit_cadcraft["errors"] == 0, report.audit_cadcraft
    assert cad.geometry_diffs == [], cad.geometry_diffs
    assert cad.extra_modelspace == []
    # 17 = número de entidades de plant_w04_spec.py. Es un valor fijado a propósito para esta
    # planta; si cambia la planta, cambia este número (limitación anotada en INFORME.md).
    assert len(cad.entities) == 17
    # XDATA de la aplicación ARQUIAGENT: CADCraft v0.21.0 no la escribe en esta planta. Solo se
    # afirma ARQUIAGENT; el DXF sí trae XDATA de la app CADCRAFT en cotas (ver run_report.json).
    assert report.xdata_arquiagent_cadcraft == 0
    assert len(cad.xdata_diffs) == 17
    # Copia sellada con ezdxf (postproceso): contenido y XDATA idénticos.
    assert sealed.all_diffs == [], sealed.all_diffs
    # DWG y PDF: solo cabecera y conversión; sin relectura directa.
    dwg = out / "plant_w04_cadcraft.dwg"
    pdf = out / "plant_w04_cadcraft.pdf"
    assert dwg.read_bytes()[:6] == b"AC1032"
    assert pdf.read_bytes()[:5] == b"%PDF-"
    assert report.dwg_conversion["returncode"] == 0
