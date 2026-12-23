"""El listado de equipos de la oficina ("K23 · Mesón de trabajo"), aparte del plano.

Llega en PDF, Excel o CSV. Solo se toma lo que está escrito: un código que sale dos veces con
nombres distintos no se resuelve, se informa."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import pypdfium2 as pdfium

from cad_worker.plan_import.model import Refused

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PART_BYTES = 40 * 1024 * 1024
MAX_PAGES = 60
MAX_ITEMS = 2000
NAME_MAX = 120
BROKEN = "No pude abrir ese listado: está dañado o tiene clave."
_CODE = re.compile(r"^([A-Z]{1,2})[ .-]?0*(\d{1,3}) ?([a-zA-Z]?)$")
_NUMBER = re.compile(r"^0*(\d{1,3}) ?([a-zA-Z]?)(?:\.0+)?\.?$")
_LEADING = re.compile(r"^([A-Z]{1,2}[.-]?\d{1,3}[a-z]?|\d{1,3}[a-z]?\.?)[ .:–-]+(?=\S*[^\W\d_]{2})")
_WORD = re.compile(r"[^\W\d_]{3}")


def read_code_list(path: Path, kind: str) -> dict[str, Any]:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese listado pesa más de 20 MB. Guarde solo la parte de los equipos.")
    readers = {"pdf": _pdf_rows, "xlsx": _xlsx_rows, "csv": _csv_rows}
    return pairs(readers[kind](path))


def pairs(rows: Iterable[Sequence[str]]) -> dict[str, Any]:
    """Código y nombre de cada fila. Sin letra ("23"), el número vale para todas las zonas."""
    full: list[tuple[str, str]] = []
    bare: list[tuple[str, str]] = []
    for row in rows:
        cells = [cell for raw in row if (cell := " ".join(raw.split()))]
        # "K23 Mesón" en una sola celda.
        parts: list[str] = []
        for cell in cells:
            lead = _LEADING.match(cell)
            parts += [lead.group(1), cell[lead.end() :]] if lead else [cell]
        marks = [(i, code) for i, part in enumerate(parts) if (code := _code(part))]
        # Dos listados lado a lado: cada código llega hasta el siguiente.
        ends = [i for i, _ in marks[1:]] + [len(parts)]
        for (i, code), end in zip(marks, ends[: len(marks)], strict=True):
            if name := _name(parts[i + 1 : end]):
                full.append((code, name))
        if not marks and parts and (number := _NUMBER.match(parts[0])):
            if name := _name(parts[1:]):
                bare.append((number.group(1) + number.group(2).lower(), name))
    # Con códigos completos, un número suelto es la cantidad o el orden de la fila.
    names: dict[str, str] = {}
    unclear: list[str] = []
    for code, name in full or bare:
        if code not in names:
            names[code] = name
        elif names[code].casefold() != name.casefold() and code not in unclear:
            unclear.append(code)
    if len(names) > MAX_ITEMS:
        raise Refused("Ese listado es demasiado largo. Guarde solo la parte de los equipos.")
    return {
        "items": [{"code": c, "name": n} for c, n in names.items() if c not in unclear],
        "unclear": unclear,
    }


def _code(text: str) -> str | None:
    """ "K-023 A" → "K23a"."""
    found = _CODE.match(text)
    return f"{found.group(1)}{found.group(2)}{found.group(3).lower()}" if found else None


def _name(cells: Sequence[str]) -> str | None:
    return next((cell[:NAME_MAX].strip() for cell in cells if _WORD.search(cell)), None)


def _pdf_rows(path: Path) -> list[list[str]]:
    try:
        doc = pdfium.PdfDocument(str(path))
    except pdfium.PdfiumError as exc:
        raise Refused(BROKEN) from exc
    rows: list[list[str]] = []
    try:
        for index in range(min(len(doc), MAX_PAGES)):
            rows += _page_rows(doc[index].get_textpage())
    except pdfium.PdfiumError as exc:
        raise Refused(BROKEN) from exc
    finally:
        doc.close()
    if not rows:
        raise Refused("Ese PDF es una imagen, sin texto. Suba una foto o una captura del listado.")
    return rows


def _page_rows(page: pdfium.PdfTextPage) -> list[list[str]]:
    """Los textos de una página por fila; un espacio ancho separa columnas."""
    words: list[tuple[float, float, float, float, str]] = []
    for i in range(page.count_rects()):
        x0, y0, x1, y1 = page.get_rect(i)
        if text := page.get_text_bounded(x0, y0, x1, y1).strip():
            words.append(((y0 + y1) / 2, max(y1 - y0, 1.0), x0, x1, text))
    lines: list[list[tuple[float, float, float, float, str]]] = []
    for word in sorted(words, key=lambda w: -w[0]):
        if lines and abs(lines[-1][0][0] - word[0]) <= 0.5 * min(lines[-1][0][1], word[1]):
            lines[-1].append(word)
        else:
            lines.append([word])
    rows: list[list[str]] = []
    for line in lines:
        cells: list[str] = []
        end = 0.0
        for _, height, x0, x1, text in sorted(line, key=lambda w: w[2]):
            if cells and x0 - end < 0.6 * height and not _code(text):
                cells[-1] += " " + text
            else:
                cells.append(text)
            end = x1
        rows.append(cells)
    return rows


def _xlsx_rows(path: Path) -> list[list[str]]:
    try:
        with zipfile.ZipFile(path) as package:
            names = package.namelist()
            shared: list[str] = []
            if "xl/sharedStrings.xml" in names:
                root = _part(package, "xl/sharedStrings.xml")
                shared = [_text(item) for item in root if _tag(item) == "si"]
            rows: list[list[str]] = []
            for name in sorted(n for n in names if re.fullmatch(r"xl/worksheets/[^/]+\.xml", n)):
                for row in _part(package, name).iter():
                    if _tag(row) == "row":
                        rows.append([_cell(cell, shared) for cell in row if _tag(cell) == "c"])
            return rows
    except (zipfile.BadZipFile, ElementTree.ParseError, KeyError, OSError, RuntimeError) as exc:
        raise Refused(BROKEN) from exc


def _part(package: zipfile.ZipFile, name: str) -> ElementTree.Element:
    with package.open(name) as part:
        data = part.read(MAX_PART_BYTES + 1)
    if len(data) > MAX_PART_BYTES:
        raise Refused("Ese listado es demasiado largo. Guarde solo la parte de los equipos.")
    return ElementTree.fromstring(data)


def _cell(cell: ElementTree.Element, shared: Sequence[str]) -> str:
    if cell.get("t") == "inlineStr":
        return _text(cell)
    value = next((v.text or "" for v in cell if _tag(v) == "v"), "")
    if cell.get("t") != "s":
        return value
    return shared[int(value)] if value.isdecimal() and int(value) < len(shared) else ""


def _text(item: ElementTree.Element) -> str:
    """El texto, que puede venir en trozos con distinto formato. Sin la guía fonética."""
    out = ""
    for child in item:
        if _tag(child) == "t":
            out += child.text or ""
        elif _tag(child) in ("r", "is"):
            out += _text(child)
    return out


def _tag(element: ElementTree.Element) -> str:
    return element.tag.rpartition("}")[2]


def _csv_rows(path: Path) -> list[list[str]]:
    data = path.read_bytes()
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", "replace")
    first = next((line for line in text.splitlines() if line.strip()), "")
    separator = max(";\t,", key=first.count)
    try:
        return list(csv.reader(io.StringIO(text), delimiter=separator))
    except csv.Error as exc:
        raise Refused(BROKEN) from exc
