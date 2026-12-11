"""Adaptador de CADCraft, solo para IMPORTAR DWG (convertirlo a DXF). CADCraft no exporta: la
exportación DXF la escribe ezdxf (ver spikes/s1-cadcraft/INFORME.md, 2.2). El binario vive fuera
del repo; se verifica su sha256 antes de ejecutarlo."""

from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path

CADCRAFT_VERSION = "0.21.0"
CADCRAFT_CLI_SHA256 = "d429ec597ecf5f0968c2fcf99b9b8775419aed33ef5f6574cfc362a6c7b1de2a"
CONVERT_TIMEOUT_SECONDS = 300


class CadcraftError(RuntimeError):
    """El binario no coincide con la versión fijada o la conversión falló."""


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def convert_dwg_to_dxf(
    cli: Path,
    dwg: Path,
    out_dir: Path,
    *,
    expected_sha256: str = CADCRAFT_CLI_SHA256,
    timeout: int = CONVERT_TIMEOUT_SECONDS,
) -> Path:
    if not cli.is_file():
        raise CadcraftError(f"CADCRAFT_CLI no existe: {cli}")
    digest = _sha256(cli)
    if digest != expected_sha256:
        raise CadcraftError(f"sha256 de cadcraft-cli = {digest}, esperado {expected_sha256}")
    out = out_dir / f"{dwg.stem}.dxf"
    try:
        proc = subprocess.run(
            [str(cli), "convert", str(dwg), str(out)],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise CadcraftError(f"convert superó {timeout} s") from exc
    if proc.returncode != 0 or not out.is_file():
        raise CadcraftError(f"convert rc={proc.returncode}: {proc.stderr[-200:]}")
    return out
