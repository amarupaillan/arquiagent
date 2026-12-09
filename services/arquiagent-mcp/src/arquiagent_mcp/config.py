"""Configuración desde variables de entorno (ver .env.example). Falla cerrado si falta algo."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

from arquiagent_mcp.auth import ConfigError, validate_agent_name, validate_digest


@dataclass(frozen=True)
class Settings:
    database_url: str
    token_sha256: str
    agent: str
    host: str
    port: int


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env

    def required(key: str) -> str:
        value = source.get(key, "").strip()
        if not value:
            raise ConfigError(f"falta {key}")
        return value

    port_raw = source.get("ARQUIAGENT_MCP_PORT", "8787").strip()
    if not port_raw.isdigit() or not 1 <= int(port_raw) <= 65535:
        raise ConfigError("ARQUIAGENT_MCP_PORT debe ser un puerto entre 1 y 65535")
    return Settings(
        database_url=required("AGENT_DATABASE_URL"),
        token_sha256=validate_digest(required("ARQUIAGENT_MCP_TOKEN_SHA256")),
        agent=validate_agent_name(required("ARQUIAGENT_MCP_AGENT")),
        host=source.get("ARQUIAGENT_MCP_HOST", "127.0.0.1").strip(),
        port=int(port_raw),
    )
