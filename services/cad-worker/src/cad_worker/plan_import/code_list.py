"""El listado de equipos de la oficina ("K23 · Mesón de trabajo"), aparte del plano.

Llega en PDF, Excel o CSV. Solo se toma lo que está escrito: un código que sale dos veces con
nombres distintos no se resuelve, se informa. La columna del nombre se reconoce por su título o
porque es la única con palabras; si hay varias, se pregunta.

Si es la ficha completa, trae también marca, modelo, cantidad y medidas (`details`). Eso solo se
toma de una columna con su título: un "2" suelto puede ser cualquier cosa."""

from __future__ import annotations

import csv
import io
import math
import re
import zipfile
from collections.abc import Iterable, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import pypdfium2 as pdfium

from cad_worker.plan_import.model import Refused

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PART_BYTES = 40 * 1024 * 1024
MAX_PAGES = 60
MAX_ITEMS = 2000
MAX_ROWS = 20_000
MAX_SHEETS = 50
TOO_LONG = "Ese listado es demasiado largo. Guarde solo la parte de los equipos."
NAME_MAX = 120
BROKEN = (
    "No pude abrir ese listado: está dañado o tiene clave. "
    "Guárdelo de nuevo sin clave, como Excel (.xlsx) o PDF."
)
_CODE = re.compile(r"^([A-Z]{1,2})[ .-]?0*(\d{1,3}) ?([a-zA-Z]?)$")
# "k23"; "m2" es una unidad y "x2", una cantidad.
_SMALL = re.compile(r"^(?!c?m[23]$|x\d)([a-z]{1,2})0*(\d{1,3})([a-z]?)$")
_NUMBER = re.compile(r"^0*(\d{1,3}) ?([a-zA-Z]?)(?:\.0+)?\.?$")
_LEADING = re.compile(
    r"^([A-Z]{1,2}[.-]?\d{1,3}[a-z]?|(?!c?m[23]\b|x\d)[a-z]{1,2}\d{1,3}[a-z]?|\d{1,3}[a-z]?\.?)"
    r"[ .:–-]+(?=\S*[^\W\d_]{2})"
)
_WORD = re.compile(r"[^\W\d_]{3}")
MAX_COLUMNS = 8
_UNIT = r"(?: ?[(\[]? ?(mm|cm|mts?|m)\.? ?[)\]]?)?"
_END = r"(?: del? (?:los )?equipos?)?[ .:]*$"
NAME_HEAD = re.compile(
    r"(?:nombres?|descripci[oó]n(?:es)?|denominaci[oó]n|designaci[oó]n|equipos?|equipamiento"
    r"|art[ií]culos?|productos?)" + _END,
    re.IGNORECASE,
)
CODE_HEAD = re.compile(r"(?:c[oó]digos?|c[oó]d|[ií]tems?|n[°º]|n[uú]mero|id)" + _END, re.IGNORECASE)
OTHER_HEAD = re.compile(
    r"(?:marcas?|modelos?|zonas?|sector(?:es)?|recintos?|[aá]reas?|ubicaci[oó]n|proveedor(?:es)?"
    r"|cant(?:idad(?:es)?)?|unidad(?:es)?|un[di]?|medidas?|dimensi[oó]n(?:es)?|precios?|valor(?:es)?"
    r"|material(?:es)?|observaci[oó]n(?:es)?|notas?|potencia|procedencia)" + _END,
    re.IGNORECASE,
)
_SIZE = (
    r"(?:medidas?|dimensi[oó]n(?:es)?)(?: generales)?(?: ?\(?[lafph](?: ?[x×] ?[lafph]){1,2}\)?)?"
)
DETAIL_HEADS = {
    "brand": re.compile(r"marcas?" + _END, re.IGNORECASE),
    "model": re.compile(r"modelos?" + _END, re.IGNORECASE),
    "quantity": re.compile(
        r"(?:cant(?:idad(?:es)?)?|unidad(?:es)?|un[di]?|n[°º] de (?:equipos|unidades))" + _END,
        re.IGNORECASE,
    ),
    "size": re.compile(_SIZE + _UNIT + r"[ .:]*$", re.IGNORECASE),
    "length": re.compile(r"(?:largo|longitud|frente)" + _UNIT + r"[ .:]*$", re.IGNORECASE),
    "width": re.compile(r"ancho" + _UNIT + r"[ .:]*$", re.IGNORECASE),
    "depth": re.compile(r"(?:fondo|profundidad|prof)" + _UNIT + r"[ .:]*$", re.IGNORECASE),
    "height": re.compile(r"(?:alto|altura)" + _UNIT + r"[ .:]*$", re.IGNORECASE),
}
_ORDER = re.compile(
    r"(?<![^\W\d_])([lafph]) ?[x×] ?([lafph])(?: ?[x×] ?([lafph]))?(?![^\W\d_])", re.I
)
_AMOUNT = re.compile(
    r"^0*(\d{1,3})(?:[.,]0+)?(?: ?(?:un|und|uni|unid|unidad|unidades|c/u)\.?)?$", re.I
)
_SIDE = r"(\d{1,5}(?:[.,]\d{1,3})?) ?(?:(mm|cm|mts?|m)\.?)?"
_SIDES = re.compile(rf"^{_SIDE} ?[x×*] ?{_SIDE}(?: ?[x×*] ?{_SIDE})?$", re.IGNORECASE)
_ONE_SIDE = re.compile(rf"^{_SIDE}$", re.IGNORECASE)
_UNITS = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "mt": 1000.0, "mts": 1000.0}
MODEL_MAX = 60
SIDE_MM = (20, 15_000)


@dataclass(frozen=True, slots=True)
class Cell:
    """Un texto y lo que ocupa a lo ancho: puntos en un PDF, número de columna en una planilla."""

    lo: float
    hi: float
    text: str


Row = list[Cell]


@dataclass(slots=True)
class Column:
    title: str
    pairs: list[tuple[str, str]]


@dataclass(slots=True)
class Detail:
    """Lo demás que dice la ficha de un código. None: no lo dice, o no se entiende."""

    brand: str | None = None
    model: str | None = None
    quantity: int | None = None
    size: str | None = None  # como está escrito
    mm: dict[str, int | None] | None = None  # w, d, h; solo si dice en qué unidad está


def read_code_list(path: Path, kind: str) -> dict[str, Any]:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese listado pesa más de 20 MB. Guarde solo la parte de los equipos.")
    readers = {"pdf": _pdf_tables, "xlsx": _xlsx_tables, "csv": _csv_tables}
    return code_names(readers[kind](path))


def code_names(tables: Iterable[Sequence[Row]]) -> dict[str, Any]:
    """Qué es cada código. Si no se sabe qué columna trae el nombre, van todas en `columns`."""
    sure: list[tuple[str, str]] = []
    open_: list[list[Column]] = []
    details: dict[str, Detail] = {}
    total = 0
    for table in tables:
        total += len(table)
        if total > MAX_ROWS:
            raise Refused(TOO_LONG)
        rows = [_split(row) for row in table]
        found = _name_columns(rows)
        if found:
            _add_details(details, rows, {code for column in found for code, _ in column.pairs})
        if len(found) == 1 and _is_sure(found[0]):
            sure += found[0].pairs
        elif found:
            open_.append(found)
    extra = {"details": [{"code": c, **asdict(d)} for c, d in details.items() if d != Detail()]}
    if not open_:
        return {**_settle(sure), "columns": [], **extra}
    if any(len(other) != len(open_[0]) for other in open_):
        raise Refused("Las hojas de ese Excel tienen columnas distintas. Suba una hoja a la vez.")
    columns = [
        {
            "title": same[0].title[:60],
            **_settle(sure + [pair for column in same for pair in column.pairs]),
        }
        for same in zip(*open_, strict=True)
    ]
    return {"items": [], "unclear": [], "columns": columns, **extra}


def _split(row: Row) -> Row:
    """ "K23 Mesón" en una sola celda son dos."""
    out: Row = []
    for cell in row:
        text = " ".join(cell.text.split())
        if lead := _LEADING.match(text):
            cut = cell.lo + (cell.hi - cell.lo) * lead.end() / len(text)
            edge = cell.lo + (cell.hi - cell.lo) * len(lead.group(1)) / len(text)
            out += [Cell(cell.lo, edge, lead.group(1)), Cell(cut, cell.hi, text[lead.end() :])]
        elif text:
            out.append(Cell(cell.lo, cell.hi, text))
    return out


def _name_columns(rows: Sequence[Row]) -> list[Column]:
    """Las columnas que pueden traer el nombre. Una sola: es esa."""
    heads = next((row for row in rows if _is_head(row)), [])

    def other(cell: Cell) -> bool:
        """Un modelo puede parecer un código: si el título dice que es otra cosa, no lo es."""
        return bool(OTHER_HEAD.match(_head_of(cell.lo, cell.hi, heads)))

    marked = [
        (row, [(c, code) for c in row if (code := _code(c.text)) and not other(c)]) for row in rows
    ]
    marked = [(row, marks) for row, marks in marked if marks]
    lettered = {id(row) for row, _ in marked}
    bare: list[tuple[Row, list[tuple[Cell, str]]]] = []
    if len(marked) <= len(rows) / 2:
        # Sin letra ("23"), el número vale para todas las zonas.
        for row in rows:
            if id(row) in lettered:
                continue
            numbers = [c for c in row if _NUMBER.match(c.text)]
            own = [c for c in numbers if CODE_HEAD.match(_head_of(c.lo, c.hi, heads))]
            if len(own) > 1:  # dos listados lado a lado
                found = [(c, any_code(c.text) or "") for c in own]
                bare.append((row, found))
            elif first := own or (numbers[:1] if row and numbers[:1] == row[:1] else []):
                number = _NUMBER.match(first[0].text)
                assert number is not None
                bare.append((row, [(first[0], number.group(1) + number.group(2).lower())]))
    named_bare = [(row, marks) for row, marks in bare if any(_is_name(c, marks) for c in row)]
    # Dos filas o más que parten con su código, como "K23 Mesón": los números son notas numeradas.
    coded = sum(
        marks[0][0] is row[0] and any(_is_name(c, marks) for c in row) for row, marks in marked
    )
    if len(named_bare) > len(marked) and coded < 2:
        # Un "A4" suelto no convierte un listado de números en uno de códigos.
        spans = _spans([marks[0][0] for _, marks in named_bare])
        marked = named_bare + [
            (row, marks)
            for row, marks in marked
            if any(marks[0][0].lo < hi and lo < marks[0][0].hi for lo, hi in spans)
        ]
    if not marked:
        return []
    several = any(len(marks) > 1 for _, marks in marked)
    columns: dict[int, Column] = {}
    texts = _spans([c for row, marks in marked for c in row if _is_name(c, marks)])
    codes = _spans([c for _, marks in marked for c, _ in marks])
    # Con dos listados lado a lado, cada código va con lo que tiene hasta el siguiente. Si el último
    # no tiene nada a su derecha, los nombres van antes de los códigos.
    before = several and bool(texts) and max(t[0] for t in texts) < codes[-1][0]
    places: dict[tuple[float, float], tuple[tuple[float, float], int]] = {}
    for own_code in codes if several else codes[:1]:
        at = codes.index(own_code)
        if not several:
            near = texts
        elif before:
            left = codes[at - 1][1] if at else -math.inf
            near = [t for t in texts if left <= t[0] < own_code[0]]
        else:
            right = codes[at + 1][0] if at + 1 < len(codes) else math.inf
            near = [t for t in texts if own_code[0] < t[0] < right]
        for order, span in enumerate(near):
            places[span] = own_code, order
    for row, marks in marked:
        for cell in row:
            if not _is_name(cell, marks):
                continue
            place = places.get(_span_of(cell, texts))
            if place is None:
                continue
            home, order = place
            code = next(
                (c for m, c in marks if not several or _span_of(m, codes) == home),
                None,
            )
            if code is not None:
                title = _head_of(*_span_of(cell, texts), heads)
                column = columns.setdefault(order, Column(title, []))
                column.title = column.title or title
                column.pairs.append((code, cell.text[:NAME_MAX].strip()))
    ordered = [columns[order] for order in sorted(columns)]
    named = [c for c in ordered if NAME_HEAD.match(c.title)]
    if len(named) == 1:
        return named
    return (named or [c for c in ordered if not OTHER_HEAD.match(c.title)])[:MAX_COLUMNS]


def _add_details(details: dict[str, Detail], rows: Sequence[Row], codes: set[str]) -> None:
    """Marca, modelo, cantidad y medidas de cada código. Con dos listados lado a lado, los títulos
    dicen de cuál es cada columna; si no alcanza para saberlo, no se toma."""
    heads = next((row for row in rows if _is_head(row)), None)
    if heads is None:
        return
    body = [row for row in rows if not _is_head(row)]
    spans = _spans([cell for row in body for cell in row])
    places: dict[tuple[float, float], tuple[str, str]] = {}
    # Con "UNIDAD" y "CANTIDAD", la unidad dice "un." o "gl.".
    counted = any(cell.text.lower().startswith("cant") for cell in heads)
    for span in spans:
        title = _head_of(*span, heads)
        for field, head in DETAIL_HEADS.items():
            if field == "quantity" and counted and not title.lower().startswith("cant"):
                continue
            if found := head.match(title):
                unit = found.group(1) if found.re.groups else None
                order = _ORDER.search(title) if field == "size" else None
                places[span] = field, (unit or "").lower() + (f"|{order.group(0)}" if order else "")
    seen: dict[str, Detail] = {}
    found_marks: list[dict[tuple[float, float], str]] = []
    for row in body:
        marks = [(cell, code) for cell in row if (code := any_code(cell.text)) in codes and code]
        # Una cantidad "2" no es el código 2.
        found_marks.append(
            {
                span: code
                for cell, code in marks
                if (span := _span_of(cell, spans)) not in places
                and not OTHER_HEAD.match(_head_of(*span, heads))
            }
        )
    homes = sorted({span for marks in found_marks for span in marks})
    owners = {span: _home_of(span, field, homes, heads) for span, (field, _) in places.items()}
    for row, own_marks in zip(body, found_marks, strict=True):
        written: dict[str, dict[str, tuple[str, str]]] = {}
        for cell in row:
            span = _span_of(cell, spans)
            place = places.get(span)
            home = owners.get(span)
            owner = own_marks.get(home) if home is not None else None
            if place is not None and owner is not None:
                field, unit = place
                own = written.setdefault(owner, {})
                # "37 un." puede venir partido en dos.
                before_it = own[field][0] + " " if field in own else ""
                own[field] = before_it + cell.text, unit
        for code, said in written.items():
            _merge(seen, code, _detail(said))
    for code, detail in seen.items():
        _merge(details, code, detail)


def _home_of(
    span: tuple[float, float], field: str, homes: Sequence[tuple[float, float]], heads: Row
) -> tuple[float, float] | None:
    """La columna de códigos de la que es una cantidad o una marca. None: no se sabe."""
    if len(homes) < 2:
        return homes[0] if homes else None
    titles = [h for h in heads if DETAIL_HEADS[field].match(h.text)]
    first = any(h.hi <= homes[0][0] for h in titles)
    last = any(h.lo >= homes[-1][1] for h in titles)
    if first == last:
        return None
    if last:  # código, equipo, cantidad
        return max((h for h in homes if h[1] <= span[0]), default=None)
    return min((h for h in homes if h[0] >= span[1]), default=None)


def any_code(text: str) -> str | None:
    if code := _code(text):
        return code
    number = _NUMBER.match(text)
    return number.group(1) + number.group(2).lower() if number else None


def _merge(details: dict[str, Detail], code: str, new: Detail) -> None:
    """Un código puede ir en dos filas, una por zona: las cantidades se suman. Lo que se contradice
    no se elige por la persona."""
    old = details.get(code)
    if old is None:
        details[code] = new
        return
    if old.quantity is None or new.quantity is None:
        old.quantity = None
    else:
        old.quantity += new.quantity
    if (old.brand or "").casefold() != (new.brand or "").casefold():
        old.brand = None
    if (old.model or "").casefold() != (new.model or "").casefold():
        old.model = None
    if old.size != new.size:
        old.size = None
    if old.mm != new.mm:
        old.mm = None


def _detail(said: dict[str, tuple[str, str]]) -> Detail:
    def text(field: str) -> str | None:
        raw = said.get(field, ("", ""))[0].strip()[:MODEL_MAX]
        # "-", "S/M", "N/A": no lo dice.
        blank = re.fullmatch(r"[-–—._/ ]*|[sn][./]?[maci]\.?", raw, re.IGNORECASE)
        return None if blank else raw

    amount = _AMOUNT.match(said.get("quantity", ("", ""))[0])
    out = Detail(text("brand"), text("model"), int(amount.group(1)) if amount else None)
    if "size" in said:
        raw, unit = said["size"]
        out.size = text("size")
        out.mm = _sides(raw, unit)
        return out
    # "Largo" y "ancho" son el frente y el fondo; "ancho" y "fondo", también.
    names = ("length", "width", "height") if "length" in said else ("width", "depth", "height")
    if "length" in said and "depth" in said:
        names = ("length", "depth", "height")
    parts = [said.get(name) for name in names]
    if any(parts):
        out.size = " x ".join(part[0] if part else "?" for part in parts)[:MODEL_MAX]
        mm = [_side(*part) if part else None for part in parts]
        if mm[0] and mm[1]:
            out.mm = {"w": mm[0], "d": mm[1], "h": mm[2]}
    return out


def _order(title: str) -> tuple[str, ...] | None:
    """ "HxAxF" → alto, frente y fondo. La "A" es ancho o alto según las otras. None: no se sabe."""
    letters = title.lower().replace(" ", "").replace("×", "x").split("x")
    if len(set(letters) - {"a"}) != len([x for x in letters if x != "a"]):
        return None
    sides = {"h": "h", "f": "d", "p": "d", "l": "w"}
    known = [sides.get(letter) for letter in letters]
    if letters.count("a") == 2:
        # "AxFxA": lo común es ancho, fondo y alto. En otro orden no se adivina.
        return ("w", "d", "h") if letters[0] == "a" and known[1] == "d" else None
    left = [side for side in ("w", "d", "h") if side not in known]
    out = tuple(side or left[0] for side in known)
    return out if len(set(out)) == len(out) and {"w", "d"} <= set(out) else None


def _sides(raw: str, unit: str) -> dict[str, int | None] | None:
    """ "190x70x85 cm" → frente, fondo y alto en mm. Sin unidad no se adivina."""
    unit, _, title = unit.partition("|")
    order = _order(title) if title else ("w", "d", "h")
    if order is None:
        return None
    found = _SIDES.match(raw.strip())
    if not found:
        return None
    texts, units = found.groups()[::2], found.groups()[1::2]
    common = next((u for u in reversed(units) if u), "") or unit
    mm = [_side(t, u or common) if t else None for t, u in zip(texts, units, strict=True)]
    if mm[0] is None or mm[1] is None or (texts[2] and mm[2] is None):
        return None
    given = [side for side in mm if side is not None]
    if title and len(given) != len(order):
        return None
    out: dict[str, int | None] = {"w": None, "d": None, "h": None}
    out.update(zip(order, given, strict=False))
    return out


def _side(raw: str, unit: str) -> int | None:
    found = _ONE_SIDE.match(raw.strip())
    factor = _UNITS.get(((found.group(2) if found else None) or unit).lower())
    if not found or factor is None:
        return None
    number = found.group(1)
    if factor == 1.0 and re.fullmatch(r"\d{1,2}[.,]\d{3}", number):
        number = re.sub(r"[.,]", "", number)  # "1.900 mm" son mil novecientos
    mm = round(float(number.replace(",", ".")) * factor)
    return mm if SIDE_MM[0] <= mm <= SIDE_MM[1] else None


def _is_sure(column: Column) -> bool:
    """Con otro título, o lo mismo para todos los códigos, puede ser la marca o la zona."""
    if column.title:
        return bool(NAME_HEAD.match(column.title))
    return len({code for code, _ in column.pairs}) < 3 or len({n for _, n in column.pairs}) > 1


def _is_name(cell: Cell, marks: Sequence[tuple[Cell, str]]) -> bool:
    return bool(_WORD.search(cell.text)) and all(cell is not mark for mark, _ in marks)


def _is_head(row: Row) -> bool:
    """La fila de títulos: dos o más conocidos. "LISTADO DE EQUIPOS" es la hoja."""
    titles = (NAME_HEAD, CODE_HEAD, OTHER_HEAD, *DETAIL_HEADS.values())
    known = [c for c in row if any(h.match(c.text) for h in titles)]
    return len(known) >= 2


def _head_of(lo: float, hi: float, heads: Row) -> str:
    """El título sobre una columna: el que más se le superpone."""
    over = [(min(hi, h.hi) - max(lo, h.lo), h.text) for h in heads]
    best = max(over, default=(0.0, ""))
    return best[1] if best[0] > 0 else ""


def _spans(cells: Sequence[Cell]) -> list[tuple[float, float]]:
    """Las columnas: celdas de distintas filas que se superponen a lo ancho."""
    out: list[tuple[float, float]] = []
    for cell in sorted(cells, key=lambda c: c.lo):
        if out and cell.lo < out[-1][1]:
            out[-1] = out[-1][0], max(out[-1][1], cell.hi)
        else:
            out.append((cell.lo, cell.hi))
    return out


def _span_of(cell: Cell, spans: Sequence[tuple[float, float]]) -> tuple[float, float]:
    return next(s for s in spans if s[0] <= cell.lo and cell.hi <= s[1])


def _settle(found: Sequence[tuple[str, str]]) -> dict[str, Any]:
    names: dict[str, str] = {}
    unclear: list[str] = []
    for code, name in found:
        if code not in names:
            names[code] = name
        elif names[code].casefold() != name.casefold() and code not in unclear:
            unclear.append(code)
    if len(names) > MAX_ITEMS:
        raise Refused(TOO_LONG)
    return {
        "items": [{"code": c, "name": n} for c, n in names.items() if c not in unclear],
        "unclear": unclear,
    }


def _code(text: str) -> str | None:
    """ "K-023 A" → "K23a"."""
    found = _CODE.match(text) or _SMALL.match(text)
    return f"{found.group(1).upper()}{found.group(2)}{found.group(3).lower()}" if found else None


def _pdf_tables(path: Path) -> list[list[Row]]:
    try:
        doc = pdfium.PdfDocument(str(path))
    except pdfium.PdfiumError as exc:
        raise Refused(BROKEN) from exc
    rows: list[Row] = []
    try:
        for index in range(min(len(doc), MAX_PAGES)):
            rows += _page_rows(doc[index].get_textpage())
    except pdfium.PdfiumError as exc:
        raise Refused(BROKEN) from exc
    finally:
        doc.close()
    if not rows:
        raise Refused("Ese PDF es una imagen, sin texto. Suba una foto o una captura del listado.")
    return [rows]


def _page_rows(page: pdfium.PdfTextPage) -> list[Row]:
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
    rows: list[Row] = []
    for line in lines:
        cells: Row = []
        for _, height, x0, x1, text in sorted(line, key=lambda w: w[2]):
            last = cells[-1] if cells else None
            if last and x0 - last.hi < 0.6 * height and not _code(text) and not _code(last.text):
                cells[-1] = Cell(last.lo, x1, f"{last.text} {text}")
            else:
                cells.append(Cell(x0, x1, text))
        rows.append(cells)
    return rows


def _xlsx_tables(path: Path) -> list[list[Row]]:
    try:
        with zipfile.ZipFile(path) as package:
            names = package.namelist()
            shared: list[str] = []
            if "xl/sharedStrings.xml" in names:
                root = _part(package, "xl/sharedStrings.xml")
                shared = [_text(item) for item in root if _tag(item) == "si"]
            sheets = sorted(n for n in names if re.fullmatch(r"xl/worksheets/[^/]+\.xml", n))
            # El tope de cada hoja no basta: un archivo chico puede traer muchas enormes.
            if (
                len(sheets) > MAX_SHEETS
                or sum(package.getinfo(name).file_size for name in sheets) > MAX_PART_BYTES
            ):
                raise Refused(TOO_LONG)
            return [
                [_placed(row, shared) for row in _part(package, name).iter() if _tag(row) == "row"]
                for name in sheets
            ]
    except (zipfile.BadZipFile, ElementTree.ParseError, KeyError, OSError, RuntimeError) as exc:
        raise Refused(BROKEN) from exc


def _placed(row: ElementTree.Element, shared: Sequence[str]) -> Row:
    """Las celdas con su columna: las vacías no vienen en el archivo."""
    out: Row = []
    at = -1
    for cell in row:
        if _tag(cell) != "c":
            continue
        letters = re.match(r"[A-Z]{1,3}", cell.get("r") or "")
        at = at + 1
        if letters:
            at = -1
            for letter in letters.group():
                at = (at + 1) * 26 + ord(letter) - ord("A")
        out.append(Cell(at, at + 0.9, _cell(cell, shared)))
    return out


def _part(package: zipfile.ZipFile, name: str) -> ElementTree.Element:
    with package.open(name) as part:
        data = part.read(MAX_PART_BYTES + 1)
    if len(data) > MAX_PART_BYTES:
        raise Refused(TOO_LONG)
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


def _csv_tables(path: Path) -> list[list[Row]]:
    data = path.read_bytes()
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", "replace")
    first = next((line for line in text.splitlines() if line.strip()), "")
    separator = max(";\t,", key=first.count)
    try:
        rows = list(csv.reader(io.StringIO(text), delimiter=separator))
        return [[[Cell(i, i + 0.9, text) for i, text in enumerate(row)] for row in rows]]
    except csv.Error as exc:
        raise Refused(BROKEN) from exc
