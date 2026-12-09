"""Prueba real del spike: DXF públicos de planta importados con CADCraft. Requiere binario y caché.

Se omite con mensaje claro si falta CADCRAFT_CLI o la caché descargada por inspect_public.py.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

import inspect_public as ip
from run_spike import CADCRAFT_CLI_SHA256, sha256_file

pytestmark = pytest.mark.spike

CACHE = Path(__file__).resolve().parent.parent / ".cache" / "public-dxf-20261209"


def test_public_plans_are_read_and_imported(tmp_path: Path) -> None:
    binary_env = os.environ.get("CADCRAFT_CLI")
    if not binary_env:
        pytest.skip("omitida: falta CADCRAFT_CLI")
    binary = Path(binary_env)
    if not binary.is_file():
        pytest.skip(f"omitida: no existe el binario {binary}")
    assert sha256_file(binary) == CADCRAFT_CLI_SHA256
    if not (CACHE / "MANIFEST.json").exists():
        pytest.skip(
            "omitida: falta la caché de DXF públicos; ejecuta inspect_public.py para descargarla"
        )

    for src in ip.PUBLIC_SOURCES:
        path = CACHE / src["file"]
        assert path.exists(), path
        assert ip.git_blob_sha1(path.read_bytes()) == src["blob_sha1"]
        info = ip.describe_source(path)
        assert info["modelspace_types"], src["file"]

        dst = tmp_path / f"cadcraft_{src['file']}"
        conv = ip.convert_with_cadcraft(binary, path, dst)
        assert conv["returncode"] == 0, conv
        before_after = ip.compare_before_after(path, dst)
        assert before_after["entities_after"] == before_after["entities_before"]
        assert before_after["missing_total"] == 0
        assert before_after["changed_total"] == 0, before_after["changed"]
        assert before_after["extra_total"] == 0, before_after["extra_after"]
