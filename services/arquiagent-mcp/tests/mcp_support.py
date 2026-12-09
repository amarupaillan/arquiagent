"""Utilidades de prueba compartidas."""

from __future__ import annotations

from typing import Any

import psycopg
import pytest


def _denied(conn: psycopg.Connection[dict[str, Any]], sql: str, params: Any) -> None:
    """Ejecuta una instrucción que debe ser rechazada y revierte, para seguir con la siguiente."""
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute(sql, params)
    conn.rollback()
