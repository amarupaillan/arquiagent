"""Lee SAB, la forma binaria en que AutoCAD guarda un sólido ACIS.

Es una lista de registros con nombre ("face", "cone-surface"), y cada uno apunta a otros por su
número. Se escribió mirando archivos reales y la descripción pública del formato: no usa código de
otro lector."""

from __future__ import annotations

import struct
from dataclasses import dataclass
from typing import Any

Vec = tuple[float, float, float]
# (clase, valor). Clases: "$" puntero, "i" entero, "d" número, "v" vector, "b" sí o no, "e" opción,
# "s" texto, "id" nombre, "{" y "}" un tramo anidado.
Token = tuple[str, Any]

_NUMBERS = {2: ("i", "<b"), 3: ("i", "<h"), 5: ("d", "<f"), 6: ("d", "<d"), 23: ("i", "<q")}
_TEXTS = {7: "<B", 8: "<H", 9: "<I", 18: "<I"}
MAX_RECORDS = 2_000_000
# Desde ACIS 7 cada registro lleva además su número y su historia. Coreco todavía guarda en ACIS 4.
WITH_HISTORY = 700
# Ceros al final que se aceptan como relleno. Al archivo que más perdió, de Coreco, le faltan 28.
MAX_FILLING = 64


class BadSolid(ValueError):
    """El sólido está dañado, o trae algo que no se sabe leer."""


@dataclass(frozen=True)
class Record:
    name: str
    tokens: list[Token]

    def pointer(self, at: int) -> int:
        kind, value = self.tokens[at]
        if kind != "$":
            raise BadSolid(f"{self.name}: se esperaba un puntero")
        return int(value)

    def of(self, kind: str) -> list[Any]:
        """Los valores de esa clase, en orden."""
        return [value for this, value in self.tokens if this == kind]


def _as_new(name: str, tokens: list[Token]) -> list[Token]:
    """Un registro antiguo, con los huecos que los nuevos llevan después del primer puntero: un
    número y, salvo en los atributos, la historia. Así lo demás se lee en un solo lugar."""
    if not tokens or tokens[0][0] != "$":
        return tokens
    gap: list[Token] = [("i", -1)] if name.endswith("attrib") else [("i", -1), ("$", -1)]
    return [tokens[0], *gap, *tokens[1:]]


def read_sab(data: bytes) -> list[Record]:
    if data[4:14] != b" BinaryFil" and data[3:13] != b" BinaryFil":
        raise BadSolid("no es SAB")
    try:
        return _records(data)
    except (struct.error, IndexError) as exc:
        raise BadSolid("el sólido está cortado") from exc


def _records(data: bytes) -> list[Record]:
    # "ACIS BinaryFile(", "ASM BinaryFile4", "ASM BinaryFile8": con 8, los enteros son de 8 bytes.
    at = 15
    wide = data[14:15] == b"8"
    whole, size = ("<q", 8) if wide else ("<i", 4)
    version = int(struct.unpack_from(whole, data, at)[0])
    at += 4 * size

    def take(form: str) -> tuple[Any, ...]:
        nonlocal at
        values = struct.unpack_from(form, data, at)
        at += struct.calcsize(form)
        return values

    def text(form: str) -> str:
        nonlocal at
        length = int(take(form)[0])
        if at + length > len(data):
            raise BadSolid("el sólido está cortado")
        value = data[at : at + length].decode("utf-8", "replace")
        at += length
        return value

    def token() -> Token:
        tag = int(take("<B")[0])
        if tag in _NUMBERS:
            kind, form = _NUMBERS[tag]
            return kind, take(form)[0]
        if tag in _TEXTS:
            return "s", text(_TEXTS[tag])
        match tag:
            case 4:
                return "i", take(whole)[0]
            case 10 | 11:
                return "b", tag == 10
            case 12:
                return "$", take(whole)[0]
            case 13:
                return "id", text("<B")
            case 14:
                return "part", text("<B")
            case 15:
                return "{", None
            case 16:
                return "}", None
            case 17:
                return "#", None
            case 19 | 20:
                return "v", take("<3d")
            case 21:
                return "e", take(whole)[0]
            case 22:
                return "uv", take("<2d")
            case _:
                raise BadSolid(f"marca desconocida: {tag}")

    # Programa, versión, fecha, escala y dos tolerancias. Los números ya van en unidades del plano.
    for _ in range(6):
        token()
    records: list[Record] = []
    now: list[Token] = []
    depth = 0
    while at < len(data):
        if data[at] == 0 and not any(data[at:]):
            if len(data) - at > MAX_FILLING:
                raise BadSolid("el sólido está cortado")
            break  # Quien lo guardó cortó las últimas letras y rellenó: falta solo ese registro.
        one = token()
        depth += (one[0] == "{") - (one[0] == "}")
        if one[0] != "#" or depth > 0:
            now.append(one)
            continue
        names = 0
        while names < len(now) and now[names][0] == "part":
            names += 1
        name = "-".join(str(value) for _, value in now[: names + 1])
        if name.startswith("End-of-"):
            break
        tokens = now[names + 1 :]
        records.append(Record(name, tokens if version >= WITH_HISTORY else _as_new(name, tokens)))
        now = []
        if len(records) > MAX_RECORDS:
            raise BadSolid("demasiadas piezas")
    return records
