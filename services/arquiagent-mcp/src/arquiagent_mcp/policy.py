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
