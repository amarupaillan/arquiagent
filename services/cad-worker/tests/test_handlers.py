"""Handlers de la cola: exportación DXF validada, rechazos deterministas e importación de calcos."""

from __future__ import annotations

import hashlib
import stat
from pathlib import Path

import pytest
from cad_worker.artifacts import ArtifactStore
from cad_worker.cadcraft import CadcraftError, convert_dwg_to_dxf
from cad_worker.config import ConfigError, Settings
from cad_worker.consumer import Consumer
from cad_worker.dxf_export import EzdxfExporter
from cad_worker.dxf_read import read_collections
from cad_worker.handlers import build_handlers

from tests.conftest import SeededDb
from tests.support import connect, plant_doc
from tests.test_queue import enqueue, job_row


def _settings(db: SeededDb, tmp_path: Path, *, cli: Path | None = None) -> Settings:
    return Settings(
        database_url=db.url,
        artifact_dir=tmp_path / "artifacts",
        import_dir=tmp_path / "imports",
        cadcraft_cli=cli,
        lease_seconds=5,
        heartbeat_seconds=1,
    )


def _run(db: SeededDb, tmp_path: Path, *, cli: Path | None = None) -> Consumer:
    settings = _settings(db, tmp_path, cli=cli)
    (tmp_path / "imports").mkdir(exist_ok=True)
    return Consumer(
        database_url=db.url,
        handlers=build_handlers(settings, ArtifactStore(settings.artifact_dir)),
        lease_seconds=5,
        heartbeat_seconds=1,
    )


def test_export_publishes_a_validated_dxf_with_matching_checksum(
    seeded: SeededDb, tmp_path: Path
) -> None:
    job_id = enqueue(
        seeded,
        "cad.export",
        idem=f"cad.export:{seeded.revision_id}:dxf",
        payload={"revision_id": seeded.revision_id, "format": "dxf"},
    )
    assert _run(seeded, tmp_path).run_once() is True
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    result = row["result"]
    path = tmp_path / "artifacts" / result["artifact"]
    assert hashlib.sha256(path.read_bytes()).hexdigest() == result["sha256"]
    assert result["validated_with"] == "ezdxf"
    assert read_collections(path)["walls"]["w1"]["thickness"] == 150


def test_export_of_revision_from_another_project_is_rejected_without_retry(
    seeded: SeededDb, tmp_path: Path
) -> None:
    with connect(seeded.url) as conn:
        other = conn.execute(
            "insert into project (org_id, name) values (%s, 'Otro') returning id", (seeded.org_id,)
        ).fetchone()
    assert other is not None
    job_id = enqueue(
        seeded,
        "cad.export",
        max_attempts=3,
        payload={"revision_id": seeded.revision_id, "format": "dxf"},
    )
    with connect(seeded.url) as conn:
        conn.execute("update job set project_id = %s where id = %s", (other["id"], job_id))
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert "no pertenece al proyecto" in row["error"]
    assert row["attempts"] == 1


@pytest.mark.parametrize("fmt", ["dwg", "pdf", "svg"])
def test_unavailable_or_unknown_export_format_fails_clearly(
    seeded: SeededDb, tmp_path: Path, fmt: str
) -> None:
    job_id = enqueue(
        seeded, "cad.export", payload={"revision_id": seeded.revision_id, "format": fmt}
    )
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["attempts"] == 1
    assert fmt in row["error"]


def test_import_dwg_without_cadcraft_fails_without_pretending(
    seeded: SeededDb, tmp_path: Path
) -> None:
    (tmp_path / "imports").mkdir()
    (tmp_path / "imports" / "plano.dwg").write_bytes(b"AC1032")
    job_id = enqueue(seeded, "cad.import", payload={"path": "plano.dwg", "kind": "dwg"})
    _run(seeded, tmp_path, cli=None).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert "CADCRAFT_CLI no configurado" in row["error"]


def test_import_rejects_paths_outside_the_import_folder(seeded: SeededDb, tmp_path: Path) -> None:
    (tmp_path / "imports").mkdir()
    (tmp_path / "secreto.dxf").write_text("0\nEOF\n")
    job_id = enqueue(seeded, "cad.import", payload={"path": "../secreto.dxf", "kind": "dxf"})
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert "carpeta de importación" in row["error"]


def test_import_of_unreadable_pdf_fails_without_retry(seeded: SeededDb, tmp_path: Path) -> None:
    """Un PDF que no se puede abrir es error determinista: falla de una vez, sin reintento."""
    (tmp_path / "imports").mkdir()
    (tmp_path / "imports" / "plano.pdf").write_bytes(b"%PDF-1.4")
    job_id = enqueue(seeded, "cad.import", payload={"path": "plano.pdf", "kind": "pdf"})
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["attempts"] == 1
    assert "no es un PDF legible" in row["error"]


def test_import_of_dxf_publishes_svg_with_read_notes(seeded: SeededDb, tmp_path: Path) -> None:
    (tmp_path / "imports").mkdir()
    EzdxfExporter().export(plant_doc(), tmp_path / "imports" / "plano.dxf")
    job_id = enqueue(seeded, "cad.import", payload={"path": "plano.dxf", "kind": "dxf"})
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    assert row["result"]["artifact"].endswith(".svg")
    assert "E-EQUIPO" in row["result"]["layers"]
    assert any("DIMENSION" in n for n in row["result"]["read_notes"])


def test_cadcraft_convert_refuses_a_binary_that_is_not_the_pinned_one(tmp_path: Path) -> None:
    cli = tmp_path / "cadcraft-cli"
    cli.write_text("#!/bin/sh\necho falso\n")
    cli.chmod(cli.stat().st_mode | stat.S_IXUSR)
    dwg = tmp_path / "plano.dwg"
    dwg.write_bytes(b"AC1032")
    with pytest.raises(CadcraftError, match="sha256 de cadcraft-cli"):
        convert_dwg_to_dxf(cli, dwg, tmp_path)


def test_cadcraft_convert_runs_the_convert_command_shape(tmp_path: Path) -> None:
    # Binario de prueba (no es CADCraft): comprueba la forma `convert <dwg> <dxf>`.
    cli = tmp_path / "fake-cadcraft"
    cli.write_text('#!/bin/sh\n[ "$1" = convert ] || exit 3\nprintf "0\\nEOF\\n" > "$3"\n')
    cli.chmod(cli.stat().st_mode | stat.S_IXUSR)
    dwg = tmp_path / "plano.dwg"
    dwg.write_bytes(b"AC1032")
    expected = hashlib.sha256(cli.read_bytes()).hexdigest()
    out = convert_dwg_to_dxf(cli, dwg, tmp_path, expected_sha256=expected)
    assert out == tmp_path / "plano.dxf"
    assert out.is_file()


def test_config_requires_database_and_sane_lease(tmp_path: Path) -> None:
    base = {"CAD_ARTIFACT_DIR": str(tmp_path), "CAD_IMPORT_DIR": str(tmp_path)}
    with pytest.raises(ConfigError, match="DATABASE_URL"):
        Settings.from_env(base)
    with pytest.raises(ConfigError, match="latido"):
        Settings.from_env(
            {
                **base,
                "DATABASE_URL": "postgres://x",
                "CAD_JOB_LEASE_SECONDS": "5",
                "CAD_JOB_HEARTBEAT_SECONDS": "5",
            }
        )
    settings = Settings.from_env({**base, "DATABASE_URL": "postgres://x"})
    assert settings.lease_seconds == 60 and settings.cadcraft_cli is None


def test_real_cadcraft_converts_a_dwg_to_a_readable_calco(tmp_path: Path) -> None:
    """Usa el binario CADCraft v0.21.0 fijado (sha256 verificado).

    Se omite si falta: el binario vive fuera del repo.
    """
    import os

    from cad_worker.calco import dxf_to_calco

    cli_env = os.environ.get("CADCRAFT_CLI", "").strip()
    if not cli_env:
        pytest.skip("CADCRAFT_CLI no definida: se omite la conversión DWG real")
    sample = os.environ.get("CADCRAFT_SAMPLE_DWG", "").strip()
    if not sample:
        pytest.skip("CADCRAFT_SAMPLE_DWG no definida: se omite la conversión DWG real")
    out = convert_dwg_to_dxf(Path(cli_env), Path(sample), tmp_path)
    calco = dxf_to_calco(out)
    assert calco.entities > 0
    assert "A-MURO" in calco.layers
