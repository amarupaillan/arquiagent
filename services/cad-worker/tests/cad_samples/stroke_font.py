"""Letras dibujadas como trazos, al estilo de `txt.shx`/`romans.shx`: en el PDF llegan como líneas.

Cada letra vive en una grilla de 4 de ancho por 6 de alto, con el origen abajo a la izquierda.
Los trazos van separados por espacios y cada punto son dos cifras: `x` e `y`."""

from __future__ import annotations

HEIGHT = 6.0
ADVANCE = 5.6

_UPPER = {
    "A": "002640 1333",
    "B": "0006364534230 03334231300000",
    "C": "4130100105163645",
    "D": "00063645413000",
    "E": "46060040 0333",
    "F": "460600 0333",
    "G": "45361605011030414323",
    "H": "0006 4046 0343",
    "I": "2026 1030 1636",
    "J": "4641301001",
    "K": "0006 4602 1340",
    "L": "060040",
    "M": "0006234640",
    "N": "00064046",
    "O": "100105163645413010",
    "P": "000636454433 3303",
    "Q": "100105163645413010 2240",
    "R": "00063645443303 2340",
    "S": "453616050413334241301001",
    "T": "0646 2620",
    "U": "060110304146",
    "V": "062046",
    "W": "0610233046",
    "X": "0046 0640",
    "Y": "062346 2320",
    "Z": "06460040",
    "0": "100105163645413010 0145",
    "1": "152620 1030",
    "2": "05163645440040",
    "3": "0516364544332342413010",
    "4": "30360242",
    "5": "460604344341301001",
    "6": "4536160501103041423303",
    "7": "064610",
    "8": "13040516364544331302011030414233",
    "9": "0110304145361605041343",
    ".": "2021",
    ",": "2110",
    ":": "2021 2425",
    "-": "1333",
    "+": "0343 2125",
    "/": "0046",
    "(": "36242230",
    ")": "16242210",
    "°": "1516262515",
    "=": "0242 0444",
    "%": "0046 0605 4041",
    "±": "0444 2226 0040",
    "x": "0044 0440",
    "'": "2625",
}
_ACCENTS = {"Á": "A", "É": "E", "Í": "I", "Ó": "O", "Ú": "U", "Ñ": "N", "Ø": "O", "Ü": "U"}

Stroke = list[tuple[float, float]]


def _parse(code: str) -> list[Stroke]:
    return [
        [(float(word[i]), float(word[i + 1])) for i in range(0, len(word) - 1, 2)]
        for word in code.split()
    ]


def glyph(char: str) -> list[Stroke]:
    if char in _UPPER:
        return _parse(_UPPER[char])
    upper = char.upper()
    if upper in _UPPER:
        return _parse(_UPPER[upper])
    if upper in _ACCENTS:
        strokes = _parse(_UPPER[_ACCENTS[upper]])
        if upper == "Ñ":
            return [*strokes, [(0.5, 7.0), (1.5, 7.6), (2.5, 7.0), (3.5, 7.6)]]
        if upper == "Ø":
            return [*strokes, [(0.0, -0.5), (4.0, 6.5)]]
        return [*strokes, [(1.8, 6.8), (3.0, 8.0)]]
    if char == " ":
        return []
    raise KeyError(f"falta la letra {char!r} en la fuente de trazos")


def text_width(text: str, height: float) -> float:
    return (len(text) * ADVANCE - (ADVANCE - 4.0)) * height / HEIGHT
