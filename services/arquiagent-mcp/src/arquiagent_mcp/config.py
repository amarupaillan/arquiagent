"""Configuración desde variables de entorno (ver .env.example). Falla cerrado si falta algo.

El servidor ya no recibe un hash de token ni un nombre de agente: cada agente trae su propio
token (D37) y la identidad sale de `private.agent_token`.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from arquiagent_mcp.auth import ConfigError


@dataclass(frozen=True)
class Settings:
    database_url: str
    host: str = "127.0.0.1"
    port: int = 8787
    asset_dir: Path | None = None
    """Área de assets del servidor (`<dir>/<org>/<proyecto>/<archivo>`). Sin ella, asset.register
    se rechaza: el SHA-256 lo calcula el servidor desde el archivo (D39)."""


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env

    database_url = source.get("AGENT_DATABASE_URL", "").strip()
    if not database_url:
        raise ConfigError("falta AGENT_DATABASE_URL")
    port_raw = source.get("ARQUIAGENT_MCP_PORT", "8787").strip()
    if not port_raw.isdigit() or not 1 <= int(port_raw) <= 65535:
        raise ConfigError("ARQUIAGENT_MCP_PORT debe ser un puerto entre 1 y 65535")
    asset_raw = source.get("ARQUIAGENT_MCP_ASSET_DIR", "").strip()
    asset_dir = Path(asset_raw) if asset_raw else None
    if asset_dir is not None and not asset_dir.is_dir():
        raise ConfigError("ARQUIAGENT_MCP_ASSET_DIR debe ser un directorio existente")
    return Settings(
        database_url=database_url,
        host=source.get("ARQUIAGENT_MCP_HOST", "127.0.0.1").strip() or "127.0.0.1",
        port=int(port_raw),
        asset_dir=asset_dir,
    )
