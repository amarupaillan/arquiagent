"""Configuración del worker desde variables de entorno. Nunca se escriben secretos en el repo."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


class ConfigError(RuntimeError):
    """Falta una variable obligatoria o tiene un valor no válido."""


@dataclass(frozen=True)
class Settings:
    database_url: str
    artifact_dir: Path
    import_dir: Path
    cadcraft_cli: Path | None
    lease_seconds: int = 60
    heartbeat_seconds: float = 10.0
    poll_seconds: float = 2.0

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        source = os.environ if env is None else env
        database_url = source.get("DATABASE_URL", "").strip()
        if not database_url:
            raise ConfigError("DATABASE_URL no está definida (ver .env.example)")
        artifact_dir = source.get("CAD_ARTIFACT_DIR", "").strip()
        import_dir = source.get("CAD_IMPORT_DIR", "").strip()
        if not artifact_dir or not import_dir:
            raise ConfigError("CAD_ARTIFACT_DIR y CAD_IMPORT_DIR son obligatorias")
        cli = source.get("CADCRAFT_CLI", "").strip()
        lease = int(source.get("CAD_JOB_LEASE_SECONDS", "60"))
        heartbeat = float(source.get("CAD_JOB_HEARTBEAT_SECONDS", "10"))
        if lease <= 0 or heartbeat <= 0 or heartbeat >= lease:
            raise ConfigError("se exige 0 < latido < lease")
        return cls(
            database_url=database_url,
            artifact_dir=Path(artifact_dir),
            import_dir=Path(import_dir),
            cadcraft_cli=Path(cli) if cli else None,
            lease_seconds=lease,
            heartbeat_seconds=heartbeat,
        )
