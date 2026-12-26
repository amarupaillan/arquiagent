"""Lee SAT, la forma escrita de un sólido ACIS que traen los DXF hasta 2010.

Dice lo mismo que SAB, pero con texto: un número no dice si es suelto o parte de un vector, y eso se
sabe por el registro en que está. Deja los mismos registros que `read_sab`."""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Sequence

from cad_worker.equipment.sab import (
    MAX_RECORDS,
    WITH_HISTORY,
    BadSolid,
    Record,
    Token,
    as_new,
)

# Qué números trae cada forma, en orden: "v" son tres. Los que sobran van sueltos.
SHAPES = {
    "plane-surface": "vvv",
    "cone-surface": "vvv",
    "sphere-surface": "vdvv",
    "torus-surface": "vvddv",
    "straight-curve": "vv",
    "ellipse-curve": "vvv",
    "point": "v",
    "transform": "vvvv",
}
TURNED = ("rotsur", "rot_spl_sur")
NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
WHOLE = re.compile(r"[-+]?\d+")
POINTER = re.compile(r"\$-?\d+")
TEXT = re.compile(r"@\d+")
SENSES = {
    "forward": False,
    "reversed": True,
    "forward_v": False,
    "reverse_v": True,
    "single": False,
    "double": True,
}
HEADER_LINES = 3


def read_sat(lines: Sequence[str]) -> list[Record]:
    try:
        version = int(lines[0].split()[0])
    except (IndexError, ValueError) as exc:
        raise BadSolid("no es SAT") from exc
    records: list[Record] = []
    for words in _split(" ".join(lines[HEADER_LINES:])):
        if words and re.fullmatch(r"-\d+", words[0]):
            words = words[1:]  # Los más antiguos numeran cada registro.
        if not words:
            continue
        name = words[0]
        if name.startswith(("End-of-", "Begin-of-")):
            break
        tokens = _tokens(name, words[1:], version)
        records.append(Record(name, tokens if version >= WITH_HISTORY else as_new(name, tokens)))
        if len(records) > MAX_RECORDS:
            raise BadSolid("demasiadas piezas")
    return records


def _split(text: str) -> Iterator[list[str]]:
    """Las palabras de cada registro. Un texto va como "@5 largo", y puede traer lo que sea."""
    words: list[str] = []
    at = 0
    while at < len(text):
        if text[at].isspace():
            at += 1
            continue
        end = at
        while end < len(text) and not text[end].isspace():
            end += 1
        word = text[at:end]
        at = end
        if TEXT.fullmatch(word):
            many = int(word[1:])
            words.append("@" + text[at + 1 : at + 1 + many])
            at += 1 + many
        elif word == "#":
            yield words
            words = []
        else:
            words.append(word)
    if words:
        yield words


def _tokens(name: str, words: list[str], version: int) -> list[Token]:
    tokens = list(_read(words))
    # Un puntero y, en los nuevos, su número: no son parte de la forma.
    head = 2 if version >= WITH_HISTORY else 1
    if name in SHAPES:
        return tokens[:head] + list(_shaped(tokens[head:], SHAPES[name]))
    if name.startswith("rgb_color"):
        return tokens[:head] + [_loose(token) for token in tokens[head:]]
    if name == "spline-surface":
        return _with_turns(tokens)
    return tokens


def _read(words: Iterable[str]) -> Iterator[Token]:
    after_limit = False
    for word in words:
        limit, after_limit = after_limit, word == "F"
        if POINTER.fullmatch(word):
            yield "$", int(word[1:])
        elif word.startswith("@"):
            yield "s", word[1:]
        elif WHOLE.fullmatch(word) and not limit:
            yield "i", int(word)
        elif NUMBER.fullmatch(word):
            # "F 6.28" es hasta dónde llega: no hace falta, y se confundiría con la forma.
            if not limit:
                yield "d", float(word)
        elif word in SENSES:
            yield "b", SENSES[word]
        elif word in "{}":
            yield word, None
        else:
            yield "id", word


def _loose(token: Token) -> Token:
    return ("d", float(token[1])) if token[0] == "i" else token


def _shaped(tokens: list[Token], shape: str) -> Iterator[Token]:
    numbers = iter([_loose(token) for token in tokens if token[0] in ("i", "d")])
    try:
        for kind in shape:
            if kind == "v":
                yield "v", (next(numbers)[1], next(numbers)[1], next(numbers)[1])
            else:
                yield next(numbers)
    except StopIteration:
        raise BadSolid("a una forma le faltan números") from None
    yield from numbers
    yield from (token for token in tokens if token[0] not in ("i", "d"))


def _with_turns(tokens: list[Token]) -> list[Token]:
    """En una curva que da la vuelta a un eje, los números seguidos van de a tres."""
    kept: list[Token] = []
    run: list[Token] = []
    # Los tramos abiertos, y si cada uno es de los que giran.
    open_: list[bool] = []
    for at, token in enumerate([*tokens, ("}", None)]):
        if token[0] in ("i", "d") and open_ and open_[-1]:
            run.append(token)
            continue
        whole = len(run) - len(run) % 3
        for i in range(0, whole, 3):
            x, y, z = (float(number) for _, number in run[i : i + 3])
            kept.append(("v", (x, y, z)))
        kept += [_loose(number) for number in run[whole:]]
        run = []
        if token[0] == "{":
            open_.append(at + 1 < len(tokens) and tokens[at + 1][1] in TURNED)
        elif token[0] == "}" and open_:
            open_.pop()
        kept.append(token)
    return kept[:-1]
