"""Handlers de la cola: `cad.export` (plano → DXF) y `cad.import` (DXF/DWG → calco SVG)."""

from __future__ import annotations

import uuid
from typing import Any

from cad_worker.artifacts import ArtifactStore
from cad_worker.cadcraft import CadcraftError, convert_dwg_to_dxf
from cad_worker.calco import dxf_to_calco
from cad_worker.config import Settings
from cad_worker.consumer import Handler, HandlerContext, NonRetryableError
from cad_worker.dxf_export import EzdxfExporter
from cad_worker.dxf_validate import validate_export
from cad_worker.queue import ClaimedJob

EXPORT_FORMATS: dict[str, str] = {
    "dxf": "unavailable",
    "dwg": "pendiente: sin vía de escritura verificada (ver Decisiones pendientes)",
    "pdf": "pendiente: sin vía de exportación autorizada (ver Decisiones pendientes)",
}
IMPORT_KINDS = ("dxf", "dwg")


def _uuid(value: Any, field: str) -> str:
    try:
        return str(uuid.UUID(str(value)))
    except (ValueError, TypeError) as exc:
        raise NonRetryableError(f"{field} no es un uuid válido") from exc


def make_export_handler(store: ArtifactStore) -> Handler:
    exporter = EzdxfExporter()

    def handle(job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]:
        revision_id = _uuid(job.payload.get("revision_id"), "revision_id")
        fmt = str(job.payload.get("format", ""))
        if fmt not in EXPORT_FORMATS:
            raise NonRetryableError(f"formato desconocido: {fmt!r}")
        if EXPORT_FORMATS[fmt] != "unavailable":
            raise NonRetryableError(f"exportar {fmt} no está disponible: {EXPORT_FORMATS[fmt]}")
        row = ctx.conn.execute(
            "select project_id, doc from revision where id = %s", (revision_id,)
        ).fetchone()
        if row is None:
            raise NonRetryableError("la revisión no existe")
        if str(row["project_id"]) != job.project_id:
            raise NonRetryableError("la revisión no pertenece al proyecto del trabajo")
        doc = row["doc"]
        key = job.idem_key or f"cad.export:{revision_id}:{fmt}"
        dest = store.path_for(key, f".{fmt}")
        tmp = store.tmp_for(dest, job.id)
        exporter.export(doc, tmp)
        errors = validate_export(tmp, doc)
        if errors:
            tmp.unlink(missing_ok=True)
            raise NonRetryableError("validación con ezdxf falló: " + "; ".join(errors[:3]))
        artifact = store.publish(tmp, dest)
        ctx.checkpoint("artifact_published")
        return {
            "format": fmt,
            "artifact": artifact.name,
            "sha256": artifact.sha256,
            "size": artifact.size,
            "revision_id": revision_id,
            "validated_with": "ezdxf",
        }

    return handle


def make_import_handler(store: ArtifactStore, settings: Settings) -> Handler:
    base = settings.import_dir.resolve()

    def handle(job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]:
        rel = str(job.payload.get("path", ""))
        kind = str(job.payload.get("kind", ""))
        if kind == "pdf":
            raise NonRetryableError(
                "importar PDF no está disponible: sin vía verificada con CADCraft "
                "(ver Decisiones pendientes)"
            )
        if kind not in IMPORT_KINDS:
            raise NonRetryableError(f"tipo de importación desconocido: {kind!r}")
        src = (base / rel).resolve()
        if not src.is_relative_to(base) or not src.is_file():
            raise NonRetryableError("el archivo no está en la carpeta de importación")
        work = store.root
        dxf_path = src
        if kind == "dwg":
            if settings.cadcraft_cli is None:
                raise NonRetryableError(
                    "CADCRAFT_CLI no configurado: importar DWG requiere CADCraft"
                )
            try:
                dxf_path = convert_dwg_to_dxf(settings.cadcraft_cli, src, work)
            except CadcraftError as exc:
                raise NonRetryableError(f"conversión DWG con CADCraft falló: {exc}") from exc
        try:
            calco = dxf_to_calco(dxf_path)
        except ValueError as exc:
            raise NonRetryableError(str(exc)) from exc
        key = job.idem_key or f"cad.import:{src}:{kind}"
        dest = store.path_for(key, ".svg")
        tmp = store.tmp_for(dest, job.id)
        tmp.write_text(calco.svg, encoding="utf-8")
        artifact = store.publish(tmp, dest)
        ctx.checkpoint("artifact_published")
        return {
            "source_kind": kind,
            "artifact": artifact.name,
            "sha256": artifact.sha256,
            "size": artifact.size,
            "layers": calco.layers,
            "entities": calco.entities,
            "read_notes": calco.read_notes,
        }

    return handle


def build_handlers(settings: Settings, store: ArtifactStore) -> dict[str, Handler]:
    return {
        "cad.export": make_export_handler(store),
        "cad.import": make_import_handler(store, settings),
    }


__all__ = ["build_handlers", "EXPORT_FORMATS", "IMPORT_KINDS"]
