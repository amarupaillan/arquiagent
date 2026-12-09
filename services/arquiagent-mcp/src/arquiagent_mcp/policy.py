"""Política de herramientas del servicio (docs/PLAN.md A12, supabase/migrations agent_role).

Reglas:
- Ningún nombre de herramienta contiene un verbo de decisión (approve, accept, publish, …).
  Aprobar, aceptar, publicar o enviar lo hace una persona desde la app.
- Los tipos de trabajo y las licencias de asset que el agente puede usar son los mismos que
  permiten las políticas RLS de `agent_role`. `tests/test_policy.py` compara ambas listas con
  el SQL de la migración para que no se separen.
"""

from __future__ import annotations

from enum import StrEnum

FORBIDDEN_NAME_SEGMENTS: frozenset[str] = frozenset(
    {
        "approve",
        "accept",
        "reject",
        "publish",
        "deliver",
        "decide",
        "send",
        "email",
        "confirm",
        "sign",
        "release",
    }
)

# Subconjunto de docs/PLAN.md A14 que `agent_job_insert` permite encolar a un agente.
AGENT_JOB_TYPES: tuple[str, ...] = (
    "cad.import",
    "scene.generate",
    "scene.preview",
    "asset.normalize",
)

# Licencias de lista cerrada para `agent_asset_insert`.
AGENT_ASSET_LICENSES: tuple[str, ...] = ("CC0", "CC-BY-4.0", "manufacturer")


class Effect(StrEnum):
    READ = "read"
    """Solo lee lo que `agent_role` puede leer (RLS de su organización)."""
    PROPOSE = "propose"
    """Escribe filas pendientes: propuestas, preguntas, borradores, assets provisionales."""
    JOB = "job"
    """Encola un trabajo para un worker. El worker no es el agente."""


def forbidden_segments(name: str) -> frozenset[str]:
    """Segmentos de un nombre de herramienta (separados por `.`) que son verbos de decisión."""
    return frozenset(name.split(".")) & FORBIDDEN_NAME_SEGMENTS


# Inventario exacto de las herramientas de docs/PLAN.md A12 (21 filas).
# status: "implemented" (nombre igual), "renamed" (implementada con otro nombre) o "blocked".
# Implementadas y renombradas: el valor es el nombre en el registro. Bloqueadas: el motivo.
A12_INVENTORY: dict[str, tuple[str, str]] = {
    "project.list": ("implemented", "project.list"),
    "project.get": ("implemented", "project.get"),
    "revision.get": ("implemented", "revision.get"),
    "revision.diff": (
        "blocked",
        "diff de documentos depende de la semántica de plan-core (TypeScript); sin contrato Python",
    ),
    "plan.validate": (
        "blocked",
        "validaciones de plan-core (TypeScript); requiere exponer un servicio o portarlas",
    ),
    "proposal.create": ("implemented", "proposal.create"),
    "question.ask": ("implemented", "question.ask"),
    "catalog.search": ("implemented", "catalog.search"),
    "catalog.get": ("implemented", "catalog.get"),
    "catalog.draft_upsert": ("renamed", "catalog.draft_create"),
    "asset.search": ("implemented", "asset.search"),
    "asset.register": ("implemented", "asset.register"),
    "scene.generate": ("implemented", "scene.generate"),
    "scene.preview": ("implemented", "scene.preview"),
    "cad.import": ("implemented", "cad.import"),
    "cad.export": (
        "blocked",
        "la política de jobs de agent_role (W09) no permite encolar cad.export; pregunta pendiente",
    ),
    "render.estimate": (
        "blocked",
        "W27: cola de render y topes aún sin contrato; sin escritura de render_job",
    ),
    "render.enqueue": (
        "blocked",
        "W27: sin contrato de cola de render; sin escritura de render_job",
    ),
    "render.dispatch_batch": (
        "blocked",
        "prohibido a agentes: render.dispatch no está en la política; lo aprueba una persona",
    ),
    "render.status": (
        "blocked",
        "W27: lectura de render_* retirada de agent_role (mínimo privilegio); sin contrato",
    ),
    "cost.summary": ("implemented", "cost.summary"),
}
