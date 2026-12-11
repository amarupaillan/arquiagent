"""Almacén local de artefactos. Nombre derivado de la clave de idempotencia (mismo trabajo, mismo
archivo) y publicación atómica: se escribe un temporal del trabajo y se reemplaza con `os.replace`.
Un corte a mitad deja como mucho un temporal, que el siguiente intento sobrescribe."""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Artifact:
    path: Path
    sha256: str
    size: int

    @property
    def name(self) -> str:
        return self.path.name


class ArtifactStore:
    def __init__(self, root: Path) -> None:
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    def path_for(self, idem_key: str, extension: str) -> Path:
        digest = hashlib.sha256(idem_key.encode("utf-8")).hexdigest()[:40]
        return self.root / f"{digest}{extension}"

    def tmp_for(self, dest: Path, job_id: str) -> Path:
        return dest.with_name(f"{dest.name}.{job_id}.tmp")

    def publish(self, tmp: Path, dest: Path) -> Artifact:
        fd = os.open(tmp, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(tmp, dest)
        dir_fd = os.open(self.root, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
        data = dest.read_bytes()
        return Artifact(path=dest, sha256=hashlib.sha256(data).hexdigest(), size=len(data))
