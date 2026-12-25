"""Qué dicen los textos, las capas y los nombres de bloque de un plano de CAD chileno."""

from __future__ import annotations

import re
import unicodedata
from functools import cache


def plain(text: str) -> str:
    base = unicodedata.normalize("NFD", text)
    kept = "".join(ch for ch in base if not unicodedata.combining(ch)).lower()
    return " ".join(re.sub(r"[_\-/]+", " ", kept).split())


_LAYERS = {
    # Escaleras, ascensores y ductos del edificio: ni muro ni equipo.
    "building": r"\bescaleras?\b|\bstairs?\b|\bascensor(es)?\b|\belevator|\bshafts?\b",
    "wall": r"\bmuros?\b|\bwalls?\b|\btabiques?\b|\bmur\b|\balbanil|\bpared"
    r"|\bse construyen?\b|\ba construir\b",  # así marca la oficina los tabiques nuevos
    "door": r"\bpuertas?\b|\bdoors?\b|\bptas?\b",
    "window": r"\bventanas?\b|\bwindows?\b|\bglaz|\bvidrios?\b|\bvent\b",
    "dim": r"\bcotas?\b|\bdims?\b|\bacotad|\banno dims",
    "axis": r"\bejes?\b|\baxis\b|\bgrid\b",
    "hatch": r"\bachurad|\bhatch|\btramas?\b|\bpatt|\bceramic|\bpavimento|\bpiso|\bfloor",
    "title": r"\bvineta\b|\bmarco\b|\btitle|\bttlb\b|\blamina\b|\bformato\b|\bborder",
    "column": r"\bpilar(es)?\b|\bcolumnas?\b|\bcols?\b|\bestructura\b",
    # Al final: "Muro jardinera" es un muro. Y un jardín infantil es un edificio.
    "plant": r"\bpaisa|\bvegetacion\b|\bjardin(?!(es)? infantil)|\barbol(es)?\b|\barbustos?\b"
    r"|\bl plnt|\blandscape",
}
_LAYER_RULES = [(kind, re.compile(rule)) for kind, rule in _LAYERS.items()]


@cache  # un plano trae unas decenas de capas y cientos de miles de líneas
def layer_kind(layer: str) -> str:
    # "planta piso 1|A-WALL": lo de antes es el nombre del archivo referido, no de la capa.
    name = plain(layer.rsplit("|", 1)[-1])
    return next((kind for kind, rule in _LAYER_RULES if rule.search(name)), "")


_EQUIPMENT_LAYER = re.compile(
    r"\bequipos?\b|\beq\b|\bequipment|\bestantes?\b|\bestanterias?\b|\bmuebles?\b|\bmesas?\b"
    r"|\bmeson(es)?\b|\bfurn|\bfixt|\bartefactos?\b"
    r"|\bcortinas?\b"
)


@cache
def is_equipment_layer(layer: str) -> bool:
    """¿Capa donde se dibujan equipos? La del listado trae solo los globos con sus códigos."""
    name = plain(layer.rsplit("|", 1)[-1])
    return bool(_EQUIPMENT_LAYER.search(name)) and "listado" not in name


_BLOCKS = {
    "door": r"\bpuertas?|\bdoor|\bpta\b|^p\d{2,3}$|vaiven",
    "window": r"\bventanas?|\bwindow|\bvent\b|^v\d{2,3}$",
    "skip": r"\bnorte?\b|\bejes?\b|\bglobo|\bgrid|\bvineta|\bmarco|\bformato|\bnivel\b|\bcorte\b"
    r"|\bseccion|\btitle|\bbubble|\barrow|\bflecha|\bescala\b|\bsimbolo",
    "column": r"\bpilar|\bcolumna",
}
_BLOCK_RULES = [(kind, re.compile(rule)) for kind, rule in _BLOCKS.items()]


def block_kind(name: str) -> str:
    words = plain(name)
    return next((kind for kind, rule in _BLOCK_RULES if rule.search(words)), "")


# Palabra o abreviatura → nombre. El orden importa: primero lo específico.
_EQUIPMENT = [
    (r"cortina ?de ?aire", "Cortina de aire"),
    (r"evaporador", "Evaporador"),
    (r"lava ?vajillas?|lava ?copas?|\blvj\b|\blv\b", "Lavavajillas"),
    (r"lava ?manos?|\blmo\b|\blm\b", "Lavamanos"),
    (r"lava ?fondos?|lava ?platos?|lava ?ollas?|fregadero|\bsink|\blf\b|\blp\b", "Lavafondos"),
    (r"campana|\bhood|extractor", "Campana"),
    (r"meson(es)? .*(refrig|fri[oa])|(mesa|base) (refrigerad|fria)", "Mesón refrigerado"),
    (r"horno|\boven|\bcombi\b", "Horno"),
    (r"freidora|\bfryer|\bfreid\b", "Freidora"),
    (r"plancha|churrasquera|\bgriddle", "Plancha"),
    (r"parrilla|\bgrill", "Parrilla"),
    (r"salamandra", "Salamandra"),
    (r"bano ?maria", "Baño maría"),
    (r"congelador|freezer|\bcong\b|\bfrz\b", "Congelador"),
    (r"camara (de )?(frio|fria|frigor|congel|refrig)", "Cámara de frío"),
    (r"refrigerador|refri\b|\brefrig?\b|\bref\b|\bfridge|visi ?cooler|heladera", "Refrigerador"),
    (r"maquina (de )?hielo|fabricador(a)? (de )?hielo|\bhielera", "Máquina de hielo"),
    (r"batidora|amasadora|mezcladora|sobadora", "Batidora"),
    (r"microondas", "Microondas"),
    (r"cafetera|maquina (de )?cafe", "Cafetera"),
    (r"basurero|\bbasura", "Basurero"),
    (r"estanteria|estante|\brack|\bestan\b", "Estantería"),
    (r"repisa|\bshelf", "Repisa"),
    (r"carro|bandejero", "Carro"),
    (r"vitrina|exhibidor", "Vitrina"),
    (r"\bcocina|\banafe|encimera|\bcoc\b|\brange\b|\bstove", "Cocina"),
    (r"meson|\bmes\b|cubierta|\bbarra\b|mostrador", "Mesón"),
    (r"\bmesas?\b|\btable", "Mesa"),
    (r"\bsillas?\b|\bchair|\bpiso alto|taburete", "Silla"),
    (r"\bwc\b|inodoro|excusado|\btoilet", "Inodoro"),
    (r"lavatorio|vanitorio", "Lavatorio"),
    (r"\bducha|\bshower", "Ducha"),
    (r"locker|casillero", "Lockers"),
]
_EQUIPMENT_RULES = [(re.compile(rule), name) for rule, name in _EQUIPMENT]

_COUNTS = [
    (re.compile(r"(\d{1,2}) ?(?:q\b|quemador|platos?\b|fuegos?\b)"), "quemadores", {"Cocina"}),
    (re.compile(r"(\d{1,2}) ?(?:t\b|tazas?\b|pozas?\b|cubetas?\b)"), "tazas", {"Lavafondos"}),
    (
        re.compile(r"(\d{1,2}) ?(?:p\b|puertas?\b|ptas?\b)"),
        "puertas",
        {"Refrigerador", "Congelador", "Mesón refrigerado"},
    ),
]

ROOMS = re.compile(
    r"\b(cocina|cocineta|bodega|despensa|bano|banos|lavado|lavaplatos|comedor|salon|sala|hall|pasillo|acceso|"
    r"recepcion|oficina|camarin(es)?|vestidor|patio|terraza|barra|bar|caja|cuarto|area|zona|despacho|"
    r"produccion|panaderia|pasteleria|camara|basura|servicio|circulacion|kitchen|storage|local|"
    r"preparacion|porcionado|garzones|logia|lavanderia|servicios|utility|antecamara|autoservicio)\b"
)
_CODE = re.compile(r"^(?:eq|e|n[°ºo.]?)?[\s.\-]*0*(\d{1,3})$", re.I)


_LEVEL = re.compile(r"^(?:%%p|[+\-±])\s?\d+(?:[.,]\d+)?$", re.I)
_AXIS = re.compile(r"^(?:[A-Z]{1,2}|\d{1,2})['´`]\d?$")


def is_mark(text: str) -> bool:
    """Un nivel de piso ("+0.19") o el globo de un eje ("C'2"): no nombran una pieza."""
    return bool(_LEVEL.match(text.strip()) or _AXIS.match(text.strip()))


def equipment_name(text: str) -> str | None:
    """Nombre en español de un equipo a partir de un texto o de un nombre de bloque."""
    words = plain(text)
    best: tuple[int, str] | None = None
    for rule, name in _EQUIPMENT_RULES:
        found = rule.search(words)
        if found and (best is None or found.start() < best[0]):
            best = found.start(), name
    if best is None:
        return None
    name = best[1]
    for rule, noun, owners in _COUNTS:
        found = rule.search(words)
        if found and name in owners:
            n = int(found.group(1))
            return f"{name} {n} {noun if n != 1 else noun.removesuffix('s').removesuffix('e')}"
    return name


def is_readable(text: str) -> bool:
    """¿Es un nombre escrito para personas ("COCINA 6 QUEMADORES") y no una abreviatura?"""
    return bool(re.search(r"[^\W\d_]{4,}", text)) and "_" not in text


def tidy(text: str) -> str:
    """ "COCINA 6 QUEMADORES" → "Cocina 6 quemadores"."""
    clean = " ".join(text.split())[:120]
    return clean[:1].upper() + clean[1:].lower() if clean.isupper() else clean


def code_of(text: str) -> str | None:
    """Número de un equipo en el cuadro: "E-03", "Nº 3" y "3" son el mismo."""
    found = _CODE.match(text.strip())
    return found.group(1) if found else None
