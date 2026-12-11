"""Utilidades compartidas del spike S6: rutas, home aislado y render de plantillas.

Nada aquí lee ~/.raven. El home de Raven siempre es `S6_RAVEN_HOME` (fuera del repo
por defecto) y se rechaza cualquier valor que apunte a la instancia del dueño.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

SPIKE_DIR = Path(__file__).resolve().parent.parent
REPO_NOTES_DIR = SPIKE_DIR / "notes"
DEFAULT_RAVEN_HOME = Path("/tmp/s6-raven-home")
DEFAULT_FAKE_PORT = 18997
DEFAULT_SERVE_PORT = 18931
OWNER_HOME = Path.home() / ".raven"
AGENT_NAME = "arquiagent-demo"
AGENT_MCP_PREFIX = "mcp_arquiagent_toy_"


# Raven reserva estas dos: `tools.disabledTools` no las quita (el log avisa "no has effect").
# Siguen existiendo como rutas (`tool_call`) y se controla lo que alcanzan con
# `tools.toolSearch.enabled: false` y con la deshabilitación de cada herramienta destino.
RAVEN_RESERVED_TOOLS = frozenset({"tool_call", "tool_search"})


def builtin_tools() -> list[str]:
    """Herramientas integradas de Raven (commit fijado), uno por línea en builtin_tools.txt."""
    lines = (SPIKE_DIR / "scripts" / "builtin_tools.txt").read_text(encoding="utf-8").split()
    return [line for line in lines if line]


def disableable_builtin_tools() -> list[str]:
    """Las integradas que la config del agente puede deshabilitar (sin las reservadas)."""
    return [t for t in builtin_tools() if t not in RAVEN_RESERVED_TOOLS]


def raven_home() -> Path:
    """Home aislado de Raven. Se niega a usar la instancia del dueño (~/.raven)."""
    raw = os.environ.get("S6_RAVEN_HOME", "").strip()
    home = Path(raw).expanduser().resolve() if raw else DEFAULT_RAVEN_HOME
    if home == OWNER_HOME.resolve():
        raise SystemExit(
            "S6_RAVEN_HOME apunta a la instancia del dueño (~/.raven); elija otro directorio"
        )
    return home


def fake_model_url() -> str:
    port = int(os.environ.get("S6_FAKE_PORT", DEFAULT_FAKE_PORT))
    return f"http://127.0.0.1:{port}/v1"


def render(template: Path, values: dict[str, str]) -> str:
    text = template.read_text(encoding="utf-8")
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", value)
    if "{{" in text:
        raise SystemExit(f"plantilla {template.name} con marcadores sin resolver")
    return text


def load_json(path: Path) -> dict[str, object]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise SystemExit(f"{path} no es un objeto JSON")
    return data


def validate_agent_config(config: dict[str, object], disableable: list[str]) -> list[str]:
    """Errores de la config del agente de demo; lista vacía = válida.

    Reglas: solo el servidor MCP `arquiagent_toy`; todas las integradas (sin las reservadas)
    deshabilitadas; `toolSearch` apagado; permisos `allow` solo para las dos herramientas MCP.
    """
    errors: list[str] = []
    tools = config.get("tools")
    if not isinstance(tools, dict):
        return ["falta el bloque tools"]
    servers = tools.get("mcpServers")
    if not isinstance(servers, dict) or set(servers) != {"arquiagent_toy"}:
        errors.append(f"mcpServers debe tener solo 'arquiagent_toy', tiene {sorted(servers or {})}")
    else:
        server = servers["arquiagent_toy"]
        if not isinstance(server, dict) or not {"command", "args", "cwd"} <= set(server):
            errors.append("arquiagent_toy necesita command, args y cwd")
    disabled = tools.get("disabledTools")
    disabled_set = set(disabled) if isinstance(disabled, list) else set()
    missing = sorted(set(disableable) - disabled_set)
    if missing:
        errors.append(f"herramientas integradas sin deshabilitar: {missing}")
    reserved = sorted(disabled_set & RAVEN_RESERVED_TOOLS)
    if reserved:
        errors.append(f"nombres reservados por Raven no admitidos en disabledTools: {reserved}")
    search = tools.get("toolSearch")
    if not isinstance(search, dict) or search.get("enabled") is not False:
        errors.append("tools.toolSearch.enabled debe ser false")
    perms = config.get("permissions")
    if not isinstance(perms, dict) or perms.get("mode") != "ask":
        errors.append("permissions.mode debe ser 'ask'")
    else:
        allowed = perms.get("tools")
        for name, tier in allowed.items() if isinstance(allowed, dict) else []:
            if tier == "allow" and not name.startswith(AGENT_MCP_PREFIX):
                errors.append(f"permiso allow fuera del MCP de juguete: {name}")
    return errors
