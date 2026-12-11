"""Escritura confinada de `note.create`.

Solo se escribe `<NOTES_DIR>/<nombre>.md`. El nombre se valida con una lista
blanca antes de tocar el disco, y la ruta final se vuelve a comprobar contra el
directorio (defensa en profundidad). Un archivo que ya existe (incluido un
symlink que apunte fuera) se rechaza con O_EXCL, así que nunca se sobrescribe.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
MAX_TEXT_CHARS = 10_000
NOTES_DIR_ENV = "ARQUIAGENT_NOTES_DIR"
SPIKE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_NOTES_DIR = SPIKE_DIR / "notes"


class NoteError(ValueError):
    """Entrada rechazada: nombre inválido, texto demasiado largo o archivo existente."""


def notes_dir() -> Path:
    """Directorio de notas: `ARQUIAGENT_NOTES_DIR` si está definido, si no `notes/` del spike."""
    raw = os.environ.get(NOTES_DIR_ENV, "").strip()
    return Path(raw).resolve() if raw else DEFAULT_NOTES_DIR.resolve()


def validate_name(name: str) -> str:
    """Devuelve el nombre si pasa la lista blanca; si no, lanza `NoteError`."""
    if not isinstance(name, str) or not NAME_PATTERN.fullmatch(name):
        raise NoteError(
            "nombre inválido: use minúsculas, dígitos y guiones (1 a 64 caracteres, "
            "sin barras, puntos ni espacios)"
        )
    return name


def create_note(name: str, text: str, base: Path | None = None) -> Path:
    """Crea `<base>/<name>.md` con `text` y devuelve la ruta escrita."""
    safe = validate_name(name)
    if not isinstance(text, str):
        raise NoteError("el texto debe ser una cadena")
    if len(text) > MAX_TEXT_CHARS:
        raise NoteError(f"el texto supera {MAX_TEXT_CHARS} caracteres")
    root = (base or notes_dir()).resolve()
    root.mkdir(parents=True, exist_ok=True)
    target = (root / f"{safe}.md").resolve()
    if target.parent != root:
        raise NoteError("la ruta escapa del directorio de notas")
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    try:
        fd = os.open(target, flags, 0o644)
    except FileExistsError as exc:
        raise NoteError(f"la nota '{safe}' ya existe") from exc
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(text)
    return target
