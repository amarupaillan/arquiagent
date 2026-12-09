"""Herramientas del dominio para los agentes (docs/PLAN.md A12).

Cada herramienta tiene: argumentos validados con Pydantic (extra prohibido), un efecto
(`Effect`) y un manejador que solo usa la conexión que le pasa `service.py`. Las herramientas no
aprueban, no aceptan, no publican y no hacen UPDATE ni DELETE: los permisos de `agent_role` lo
impiden aunque alguien agregue una herramienta por error (ver tests/test_authz_boundary.py).

Herramientas de A12 sin implementar todavía (dependen de otros paquetes): `revision.diff` y
`plan.validate` (plan-core es TypeScript), `cad.export` (no permitido a agentes por la política
de jobs), `render.*` (W27), `delivery.publish` y `revision.approve`, `proposal.accept`, que no
existen a propósito.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal, cast
from uuid import UUID

from arquiagent_ops import OP_ADAPTER
from psycopg import Connection
from psycopg.types.json import Jsonb
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from arquiagent_mcp.policy import AGENT_ASSET_LICENSES, Effect

MAX_JSON_BYTES = 64_000
MAX_OPS = 500


class DomainRejected(Exception):
    """Una regla de negocio impide cumplir la petición (no existe o no coincide)."""


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProjectListArgs(_Args):
    limit: int = Field(default=50, ge=1, le=100)


class ProjectGetArgs(_Args):
    project_id: UUID


class RevisionGetArgs(_Args):
    revision_id: UUID


class CostSummaryArgs(_Args):
    pass


class ProposalCreateArgs(_Args):
    project_id: UUID
    revision_id: UUID
    intent_id: UUID | None = None
    ops: list[dict[str, Any]] = Field(max_length=MAX_OPS)
    reading: str | None = Field(default=None, max_length=500)
    confidence: float | None = Field(default=None, ge=0, le=1)
    model: str | None = Field(default=None, max_length=100)
    latency_ms: int | None = Field(default=None, ge=0)

    @field_validator("ops")
    @classmethod
    def _ops_match_contract(cls, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Cada operación debe validar contra packages/ops-schema (el contrato de la IA)."""
        for index, op in enumerate(value):
            try:
                OP_ADAPTER.validate_python(op)
            except ValidationError as exc:
                first = exc.errors()[0]
                where = ".".join(str(part) for part in first["loc"]) or "operación"
                raise ValueError(f"ops[{index}] no cumple el esquema en {where}") from None
        return value


class QuestionAskArgs(_Args):
    project_id: UUID
    revision_id: UUID
    text: str = Field(min_length=1, max_length=500)
    options: list[str] = Field(default_factory=list, max_length=6)

    @field_validator("options")
    @classmethod
    def _options_short(cls, value: list[str]) -> list[str]:
        if any(not 1 <= len(opt) <= 120 for opt in value):
            raise ValueError("cada opción debe tener entre 1 y 120 caracteres")
        return value


class CatalogSearchArgs(_Args):
    query: str = Field(min_length=1, max_length=200)
    limit: int = Field(default=20, ge=1, le=50)


class CatalogGetArgs(_Args):
    catalog_item_id: UUID


class Requirement(_Args):
    type: str = Field(min_length=1, max_length=60)
    spec: str = Field(min_length=1, max_length=300)
    source: str = Field(min_length=1, max_length=2048)


class Dims(_Args):
    w: float = Field(gt=0, le=20_000)
    d: float = Field(gt=0, le=20_000)
    h: float = Field(gt=0, le=20_000)


class CatalogDraftCreateArgs(_Args):
    """Alta de un ítem en borrador. Nunca confirma ni fija precio (lo hace el operador)."""

    @model_validator(mode="after")
    def _dims_need_source(self) -> CatalogDraftCreateArgs:
        # CONTEXT regla 2: sin fuente no hay dato técnico (catalog_item no tiene provisional).
        if self.dims_mm is not None and not self.source_url:
            raise ValueError("dims_mm requiere source_url (fuente del dato)")
        return self

    category: str = Field(min_length=1, max_length=80)
    brand: str | None = Field(default=None, max_length=80)
    model: str | None = Field(default=None, max_length=80)
    sku: str | None = Field(default=None, max_length=80)
    dims_mm: Dims | None = None
    requirements: list[Requirement] = Field(default_factory=list, max_length=50)
    source_url: str | None = Field(default=None, max_length=2048, pattern=r"^https://")


class AssetSearchArgs(_Args):
    query: str = Field(min_length=1, max_length=200)
    limit: int = Field(default=20, ge=1, le=50)


class AssetRegisterArgs(_Args):
    """Registra un asset como provisional. La licencia debe estar en lista cerrada."""

    kind: Literal["texture", "hdri", "model", "datasheet", "photo"]
    name: str = Field(min_length=1, max_length=200)
    source_url: str = Field(max_length=2048, pattern=r"^https://")
    license: Literal["CC0", "CC-BY-4.0", "manufacturer"]
    attribution: str | None = Field(default=None, max_length=300)
    storage_path: str = Field(min_length=1, max_length=500)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    meta: dict[str, Any] = Field(default_factory=dict)


class JobArgs(_Args):
    project_id: UUID
    payload: dict[str, Any]
    idem_key: str | None = Field(default=None, min_length=1, max_length=128)


@dataclass(frozen=True)
class Ctx:
    conn: Connection[dict[str, Any]]
    org_id: UUID
    agent: str


Handler = Callable[[Ctx, Any], dict[str, Any]]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    effect: Effect
    description: str
    args: type[_Args]
    handler: Handler


def _plain(value: Any) -> Any:
    """Convierte filas de Postgres (UUID, Decimal, datetime) a JSON plano."""
    return json.loads(json.dumps(value, default=str))


def _row(value: Any) -> dict[str, Any]:
    return cast("dict[str, Any]", _plain(value))


def _one(ctx: Ctx, sql: str, params: tuple[Any, ...], what: str) -> dict[str, Any]:
    row = ctx.conn.execute(sql, params).fetchone()
    if row is None:
        raise DomainRejected(f"{what} no existe o no es visible para este agente")
    return row


def _revision_in_project(ctx: Ctx, revision_id: UUID, project_id: UUID) -> None:
    _one(
        ctx,
        "select id from revision where id = %s and project_id = %s",
        (revision_id, project_id),
        "la revisión en ese proyecto",
    )


# ── Lectura ─────────────────────────────────────────────────


def project_list(ctx: Ctx, args: ProjectListArgs) -> dict[str, Any]:
    rows = ctx.conn.execute(
        "select id, name, phase, created_at from project order by created_at desc limit %s",
        (args.limit,),
    ).fetchall()
    return {"projects": _plain(rows)}


def project_get(ctx: Ctx, args: ProjectGetArgs) -> dict[str, Any]:
    # Sin client_name ni address: datos de cliente no se entregan a agentes (migración W17).
    row = _one(
        ctx,
        "select id, name, phase, settings, created_at from project where id = %s",
        (args.project_id,),
        "el proyecto",
    )
    return {"project": _row(row)}


def revision_get(ctx: Ctx, args: RevisionGetArgs) -> dict[str, Any]:
    row = _one(
        ctx,
        "select id, project_id, kind, seq, parent_id, status, stale, doc, ops, created_at "
        "from revision where id = %s",
        (args.revision_id,),
        "la revisión",
    )
    return {"revision": _row(row)}


def cost_summary(ctx: Ctx, _args: CostSummaryArgs) -> dict[str, Any]:
    rows = ctx.conn.execute(
        "select source, coalesce(sum(usd), 0) as usd from cost_ledger "
        "where at >= date_trunc('month', now()) group by source order by source",
    ).fetchall()
    by_source = {str(r["source"]): str(r["usd"]) for r in rows}
    total = sum((r["usd"] for r in rows), start=0)
    return {"month_usd_by_source": by_source, "month_usd_total": str(total)}


def catalog_search(ctx: Ctx, args: CatalogSearchArgs) -> dict[str, Any]:
    pattern = "%" + _escape_like(args.query) + "%"
    rows = ctx.conn.execute(
        "select id, category, brand, model, sku, status from catalog_item "
        "where category ilike %(p)s or brand ilike %(p)s or model ilike %(p)s or sku ilike %(p)s "
        "order by created_at desc limit %(n)s",
        {"p": pattern, "n": args.limit},
    ).fetchall()
    return {"items": _plain(rows)}


def catalog_get(ctx: Ctx, args: CatalogGetArgs) -> dict[str, Any]:
    row = _one(
        ctx,
        "select id, category, brand, model, sku, dims_mm, requirements, price, source_url, status "
        "from catalog_item where id = %s",
        (args.catalog_item_id,),
        "el ítem de catálogo",
    )
    return {"item": _row(row)}


def asset_search(ctx: Ctx, args: AssetSearchArgs) -> dict[str, Any]:
    pattern = "%" + _escape_like(args.query) + "%"
    rows = ctx.conn.execute(
        "select id, kind, name, license, provisional, storage_path from asset "
        "where name ilike %(p)s or kind ilike %(p)s order by created_at desc limit %(n)s",
        {"p": pattern, "n": args.limit},
    ).fetchall()
    return {"assets": _plain(rows)}


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ── Propuestas (siempre pendientes) ─────────────────────────


def proposal_create(ctx: Ctx, args: ProposalCreateArgs) -> dict[str, Any]:
    _revision_in_project(ctx, args.revision_id, args.project_id)
    if args.intent_id is not None:
        _one(
            ctx,
            "select id from intent where id = %s and project_id = %s",
            (args.intent_id, args.project_id),
            "la intención en ese proyecto",
        )
    _check_json_size(args.ops, "ops")
    row = ctx.conn.execute(
        "insert into proposal (org_id, project_id, revision_id, intent_id, source, ops, reading, "
        "confidence, model, latency_ms) "
        "values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning id, status",
        (
            ctx.org_id,
            args.project_id,
            args.revision_id,
            args.intent_id,
            f"agent:{ctx.agent}",
            Jsonb(args.ops),
            args.reading,
            args.confidence,
            args.model,
            args.latency_ms,
        ),
    ).fetchone()
    assert row is not None
    return _row(row)


def question_ask(ctx: Ctx, args: QuestionAskArgs) -> dict[str, Any]:
    _revision_in_project(ctx, args.revision_id, args.project_id)
    question = {"text": args.text, "options": args.options}
    row = ctx.conn.execute(
        "insert into proposal (org_id, project_id, revision_id, source, ops, question) "
        "values (%s, %s, %s, %s, %s, %s) returning id, status",
        (
            ctx.org_id,
            args.project_id,
            args.revision_id,
            f"agent:{ctx.agent}",
            Jsonb([]),
            Jsonb(question),
        ),
    ).fetchone()
    assert row is not None
    return _row(row)


# ── Catálogo y assets (borrador / provisional) ──────────────


def catalog_draft_create(ctx: Ctx, args: CatalogDraftCreateArgs) -> dict[str, Any]:
    dims = args.dims_mm.model_dump() if args.dims_mm is not None else None
    requirements = [r.model_dump() for r in args.requirements]
    row = ctx.conn.execute(
        "insert into catalog_item (org_id, category, brand, model, sku, dims_mm, requirements, "
        "source_url) values (%s, %s, %s, %s, %s, %s, %s, %s) returning id, status",
        (
            ctx.org_id,
            args.category,
            args.brand,
            args.model,
            args.sku,
            Jsonb(dims) if dims is not None else None,
            Jsonb(requirements),
            args.source_url,
        ),
    ).fetchone()
    assert row is not None
    return _row(row)


def _check_org_path(ctx: Ctx, path: str, label: str) -> None:
    """Convención de supabase/migrations/20261209120400: <organización>/<proyecto>/<archivo>.

    Usada por storage_path (asset.register) y por payload.path (cad.import).

    La organización debe ser la del agente y el proyecto debe ser visible para ella (RLS).
    """
    prefix = f"{ctx.org_id}/"
    if not path.startswith(prefix) or ".." in path or "\\" in path:
        raise DomainRejected("storage_path debe empezar por la organización del agente")
    parts = path[len(prefix) :].split("/")
    if len(parts) != 2 or not parts[1]:
        raise DomainRejected("storage_path debe tener la forma <organización>/<proyecto>/<archivo>")
    try:
        project_id = UUID(parts[0])
    except ValueError as exc:
        raise DomainRejected("el segmento de proyecto de storage_path no es un UUID") from exc
    _one(ctx, "select id from project where id = %s", (project_id,), "el proyecto de storage_path")


def asset_register(ctx: Ctx, args: AssetRegisterArgs) -> dict[str, Any]:
    if args.license not in AGENT_ASSET_LICENSES:  # defensa en profundidad; RLS lo repite
        raise DomainRejected("licencia fuera de la lista permitida")
    _check_json_size(args.meta, "meta")
    _check_org_path(ctx, args.storage_path, "storage_path")
    row = ctx.conn.execute(
        "insert into asset (org_id, kind, name, source_url, license, attribution, storage_path, "
        "sha256, meta, provisional, fetched_at) "
        "values (%s, %s, %s, %s, %s, %s, %s, %s, %s, true, now()) returning id, provisional",
        (
            ctx.org_id,
            args.kind,
            args.name,
            args.source_url,
            args.license,
            args.attribution,
            args.storage_path,
            args.sha256,
            Jsonb(args.meta),
        ),
    ).fetchone()
    assert row is not None
    return _row(row)


# ── Trabajos para workers ───────────────────────────────────


def _enqueue(ctx: Ctx, job_type: str, args: JobArgs) -> dict[str, Any]:
    _check_json_size(args.payload, "payload")
    if job_type == "cad.import":
        # El worker resuelve payload.path dentro de CAD_IMPORT_DIR: se ata a la organización aquí.
        path = args.payload.get("path")
        if not isinstance(path, str) or not path:
            raise DomainRejected("cad.import requiere payload.path")
        _check_org_path(ctx, path, "payload.path")
    # RLS limita el proyecto a la organización del agente; sin esto podría referenciarse uno ajeno.
    _one(ctx, "select id from project where id = %s", (args.project_id,), "el proyecto")
    revision_id = args.payload.get("revision_id")
    if revision_id is not None:
        try:
            rid = UUID(str(revision_id))
        except ValueError as exc:
            raise DomainRejected("payload.revision_id no es un UUID") from exc
        _revision_in_project(ctx, rid, args.project_id)
    # La clave se guarda con prefijo de organización: la restricción UNIQUE es global, y sin el
    # prefijo una clave ajena bloquearía la legítima y revelaría qué claves existen.
    scoped_key = None if args.idem_key is None else f"{ctx.org_id}:{args.idem_key}"
    row = ctx.conn.execute(
        "insert into job (org_id, project_id, type, payload, idem_key) "
        "values (%s, %s, %s, %s, %s) on conflict (idem_key) do nothing returning id, status",
        (ctx.org_id, args.project_id, job_type, Jsonb(args.payload), scoped_key),
    ).fetchone()
    if row is None:  # misma clave en la organización: solo vale si es el mismo trabajo
        existing = _one(
            ctx,
            "select id, status, type, project_id from job where idem_key = %s",
            (scoped_key,),
            "el trabajo con esa clave",
        )
        if str(existing["project_id"]) != str(args.project_id) or existing["type"] != job_type:
            raise DomainRejected("la clave de idempotencia ya se usó para otro trabajo")
        return {"id": str(existing["id"]), "status": existing["status"], "duplicate": True}
    return {**_row(row), "duplicate": False}


def cad_import(ctx: Ctx, args: JobArgs) -> dict[str, Any]:
    return _enqueue(ctx, "cad.import", args)


def scene_generate(ctx: Ctx, args: JobArgs) -> dict[str, Any]:
    return _enqueue(ctx, "scene.generate", args)


def scene_preview(ctx: Ctx, args: JobArgs) -> dict[str, Any]:
    return _enqueue(ctx, "scene.preview", args)


def _check_json_size(value: Any, label: str) -> None:
    if len(json.dumps(value, default=str).encode("utf-8")) > MAX_JSON_BYTES:
        raise DomainRejected(f"{label} supera {MAX_JSON_BYTES} bytes")


# ── Registro ────────────────────────────────────────────────

TOOLS: tuple[ToolSpec, ...] = (
    ToolSpec(
        "project.list",
        Effect.READ,
        "Lista proyectos de la organización.",
        ProjectListArgs,
        project_list,
    ),
    ToolSpec(
        "project.get", Effect.READ, "Datos de un proyecto y su fase.", ProjectGetArgs, project_get
    ),
    ToolSpec(
        "revision.get",
        Effect.READ,
        "Documento y operaciones de una revisión.",
        RevisionGetArgs,
        revision_get,
    ),
    ToolSpec(
        "cost.summary",
        Effect.READ,
        "Gasto del mes por fuente (llm, stt, scrape, gpu).",
        CostSummaryArgs,
        cost_summary,
    ),
    ToolSpec(
        "asset.search",
        Effect.READ,
        "Busca assets (nombre o tipo) de la organización.",
        AssetSearchArgs,
        asset_search,
    ),
    ToolSpec(
        "catalog.search", Effect.READ, "Busca ítems de catálogo.", CatalogSearchArgs, catalog_search
    ),
    ToolSpec(
        "catalog.get", Effect.READ, "Detalle de un ítem de catálogo.", CatalogGetArgs, catalog_get
    ),
    ToolSpec(
        "proposal.create",
        Effect.PROPOSE,
        "Crea una propuesta pendiente sobre una revisión. Nunca la acepta.",
        ProposalCreateArgs,
        proposal_create,
    ),
    ToolSpec(
        "question.ask",
        Effect.PROPOSE,
        "Deja una pregunta para el arquitecto en la app.",
        QuestionAskArgs,
        question_ask,
    ),
    ToolSpec(
        "catalog.draft_create",
        Effect.PROPOSE,
        "Crea un ítem de catálogo en borrador (sin precio ni confirmación).",
        CatalogDraftCreateArgs,
        catalog_draft_create,
    ),
    ToolSpec(
        "asset.register",
        Effect.PROPOSE,
        "Registra un asset provisional con licencia de lista cerrada.",
        AssetRegisterArgs,
        asset_register,
    ),
    ToolSpec(
        "cad.import", Effect.JOB, "Encola importación de un archivo CAD.", JobArgs, cad_import
    ),
    ToolSpec(
        "scene.generate", Effect.JOB, "Encola generación de maqueta 3D.", JobArgs, scene_generate
    ),
    ToolSpec(
        "scene.preview",
        Effect.JOB,
        "Encola previsualización rápida de la maqueta.",
        JobArgs,
        scene_preview,
    ),
)
