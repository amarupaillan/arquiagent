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


# Inventario exacto de las herramientas de docs/PLAN.md A12 (19, tras D38).
# status: "implemented" (el valor es el mismo nombre, presente en el registro) o "blocked"
# (el valor es el motivo). tests/test_policy.py lo compara con la tabla de PLAN.md y el registro.
PLAN_CORE_BRIDGE_PENDING = "espera el puente CLI de plan-core (W31, PR #17)"
RENDER_PENDING = "W27: cola de render con topes, aún sin contrato"

A12_INVENTORY: dict[str, tuple[str, str]] = {
    "project.list": ("implemented", "project.list"),
    "project.get": ("implemented", "project.get"),
    "revision.get": ("implemented", "revision.get"),
    # D38 + D27: se llama a plan-core por su puente CLI de Node, que llega con W31 (PR #17).
    "revision.diff": ("blocked", PLAN_CORE_BRIDGE_PENDING),
    "plan.validate": ("blocked", PLAN_CORE_BRIDGE_PENDING),
    "proposal.create": ("implemented", "proposal.create"),
    "question.ask": ("implemented", "question.ask"),
    "catalog.search": ("implemented", "catalog.search"),
    "catalog.get": ("implemented", "catalog.get"),
    "catalog.draft_create": ("implemented", "catalog.draft_create"),
    "asset.search": ("implemented", "asset.search"),
    "asset.register": ("implemented", "asset.register"),
    "scene.generate": ("implemented", "scene.generate"),
    "scene.preview": ("implemented", "scene.preview"),
    "cad.import": ("implemented", "cad.import"),
    "render.estimate": ("blocked", RENDER_PENDING),
    "render.enqueue": ("blocked", RENDER_PENDING),
    "render.status": ("blocked", RENDER_PENDING),
    "cost.summary": ("implemented", "cost.summary"),
}

# D38: herramientas que nunca se exponen a un agente (las lanza una persona desde la app).
FORBIDDEN_TOOLS: dict[str, str] = {
    "cad.export": "D38: la exportación la lanza una persona; agent_job_insert no admite el tipo",
    "render.dispatch_batch": "D38: el lote de render lo aprueba una persona y tiene tope de costo",
}

# D36: claves de `project.settings` que el agente puede leer (lista blanca, falla cerrada).
# Un dict anidado lista sus propias claves permitidas; `None` deja pasar el valor completo.
# `fondo.ruta` y `fondo.nombre` (archivo del cliente) quedan fuera a propósito. Toda clave
# nueva de settings (W11 u otro paquete) queda oculta hasta agregarla aquí con su test.
PROJECT_SETTINGS_WHITELIST: dict[str, frozenset[str] | None] = {
    "escala": None,
    "tolerancia_mm": None,
    "capas": None,
    "calibracion": frozenset({"p1", "p2", "distanceMm", "distanceUnits", "mmPerUnit"}),
    "fondo": frozenset({"tipo", "ancho", "alto", "unidad"}),
}
