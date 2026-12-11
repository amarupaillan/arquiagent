"""Auditoría de DXF para el spike S1: conteos reales de ezdxf y reciprocidad de reactores.

Los números que cita INFORME.md salen de aquí, guardados en run_report.json y public_report.json.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from ezdxf.document import Drawing


def _normalize(message: str) -> str:
    """Quita identificadores (handles, nombres de entidad) para agrupar mensajes parecidos."""
    text = re.sub(r"\(#?[0-9A-Fa-f]+\)", "(#)", message)
    text = re.sub(r"group #[0-9A-Fa-f]+", "group #", text)
    return text[:120]


def audit_summary(doc: Drawing) -> dict[str, Any]:
    """Conteos de doc.audit(): reparaciones y errores, agrupados por tipo de mensaje."""
    auditor = doc.audit()
    kinds: Counter[str] = Counter(_normalize(str(f.message)) for f in auditor.fixes)
    return {
        "fixes": len(auditor.fixes),
        "errors": len(auditor.errors),
        "fix_kinds": dict(kinds.most_common()),
        "error_samples": [str(e.message)[:160] for e in auditor.errors[:5]],
    }


def reactor_reciprocity(doc: Drawing) -> dict[str, Any]:
    """Para cada entidad del espacio modelo y cada reactor que declara, comprueba si el objeto
    reactor la reconoce a su vez (su propietario o su lista de reactores contiene a la entidad).

    Un reactor no recíproco es una referencia de una sola vía: la entidad lo declara, pero el
    objeto no la declara de vuelta. Es un hecho medido; no se intenta interpretarlo aquí.
    """
    non_reciprocal: list[dict[str, str]] = []
    declared = 0
    for entity in doc.modelspace():
        handle = str(entity.dxf.handle)
        get_reactors = getattr(entity, "get_reactors", None)
        if get_reactors is None:
            continue
        for reactor_handle in get_reactors():
            declared += 1
            obj = doc.entitydb.get(str(reactor_handle))
            if obj is None:
                non_reciprocal.append(
                    {
                        "entity": handle,
                        "type": entity.dxftype(),
                        "reactor": str(reactor_handle),
                        "reactor_type": "(no existe)",
                        "reason": "el reactor no está en la base",
                    }
                )
                continue
            back_refs = set()
            obj_owner = obj.dxf.get("owner")
            if obj_owner is not None:
                back_refs.add(str(obj_owner))
            obj_reactors = getattr(obj, "get_reactors", None)
            if obj_reactors is not None:
                back_refs.update(str(h) for h in obj_reactors())
            if handle not in back_refs:
                non_reciprocal.append(
                    {
                        "entity": handle,
                        "type": entity.dxftype(),
                        "reactor": str(reactor_handle),
                        "reactor_type": obj.dxftype(),
                        "reason": f"el reactor declara propietario/reactores {sorted(back_refs)}",
                    }
                )
    return {
        "declared": declared,
        "non_reciprocal_count": len(non_reciprocal),
        "non_reciprocal": non_reciprocal,
    }
