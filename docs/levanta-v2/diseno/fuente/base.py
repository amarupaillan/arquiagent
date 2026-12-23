"""Copia de `levanta/docs/diseno/fuente/base.py` (aprobada), con página HTML común y cuatro íconos nuevos. El sistema de Levanta: colores, letra, medidas y las piezas con que se arma cada pantalla. Todo sale de `tokens.json`."""
import json
import re
from pathlib import Path

AQUI = Path(__file__).parent
TOKENS = json.loads((AQUI.parent / "tokens.json").read_text())
SALIDA = AQUI / "html"
FOTOS = AQUI.parent / "pantallas"
W, H = 390, 844

K = {n: c["valor"] for n, c in TOKENS["color"].items()}
FONDO, HONDO, TINTA, CELESTE, LAPIZ, AMARILLO, AVISO = (K[n] for n in ("fondo", "hondo", "tinta", "celeste", "lapiz", "amarillo", "aviso"))
LETRA = "Jost, 'Century Gothic', 'Avenir Next', sans-serif"
RADIO = TOKENS["borde"]["radio"]
TRAZO = f"{TOKENS['borde']['grosor']}px solid"
BORDE = TOKENS["espacio"]["borde"]
ABAJO = TOKENS["espacio"]["segura_abajo"]
VELO = f"background: {TOKENS['velo']['valor']}; opacity: {TOKENS['velo']['opacidad']}"
UNA_LINEA = "overflow: hidden; text-overflow: ellipsis; white-space: nowrap"


def junta(m):
    """En los textos, el ≈ y la unidad no se separan de su número al bajar de línea."""
    return ">" + re.sub(r"(\d) (cm|m²|m)\b", "\\1\u00a0\\2", m[1].replace("≈ ", "≈\u00a0")) + "<"


def tablero(archivo, titulo, cuerpo, fondo=FONDO):
    cuerpo = re.sub(r">([^<]+)<", junta, cuerpo)
    cuerpo = cuerpo.replace('href="None.html"', 'href="#"')  # sale de la parte D
    SALIDA.mkdir(exist_ok=True)
    (SALIDA / f"{archivo}.html").write_text(f"""<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>{titulo}</title>
<link href="https://fonts.googleapis.com/css2?family=Jost:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>
body{{margin:0}}
button,input{{font:inherit}}button{{cursor:pointer}}
a:focus-visible,button:focus-visible{{outline:3px solid {AMARILLO};outline-offset:3px}}
</style>
</head>
<body>
<div id="pantalla" style="position: relative; width: {W}px; height: {H}px; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; background: {fondo}; color: {TINTA}; font-family: {LETRA}">
{cuerpo}
</div>
</body>
</html>
""")


# ---------- íconos: trazo de 2, dibujados aquí ----------
def icono(nombre, color, alto=24):
    ancho, caja, d = {
        "volver": (11, "0 0 11 18", '<path d="M9 2L2 9l7 7"/>'),
        "sigue": (11, "0 0 11 18", '<path d="M2 2l7 7-7 7"/>'),
        "borrar": (30, "0 0 30 24", '<path d="M9 3h18v18H9L2 12z"/><path d="M14.5 8.5l7 7M21.5 8.5l-7 7"/>'),
        "mandar": (20, "0 0 20 24", '<path d="M10 15V2M5 6.5L10 2l5 4.5M5 10H2v12h16V10h-3"/>'),
        "voz": (26, "0 0 26 24", '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M17 8.500a5 5 0 0 1 0 7M20 5a10 10 0 0 1 0 14"/>'),
        "callada": (26, "0 0 26 24", '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M17.500 9l6 6M23.500 9l-6 6"/>'),
        "pausa": (16, "0 0 16 24", '<path d="M4 4v16M12 4v16"/>'),
        "foto": (26, "0 0 26 24", '<path d="M3 7h5l2-3h6l2 3h5v13H3z"/><circle cx="13" cy="13" r="4"/>'),
        "aviso": (26, "0 0 26 24", '<path d="M13 2.5L24 21.5H2z"/><path d="M13 9.5v5.5M13 18v.4"/>'),
        "sin-senal": (28, "0 0 28 24", '<path d="M3 9.2c3-2.9 6.800-4.500 11-4.500s8 1.600 11 4.500M7.300 13.600c1.800-1.700 4.100-2.700 6.700-2.700s4.900 1 6.700 2.700M14 19.600v.3"/><path d="M4.500 21.500L23.500 2.500"/>'),
        "listo": (22, "0 0 22 18", '<path d="M2 9.500L8 15.500L20 2.500"/>'),
        "cerrar": (20, "0 0 20 20", '<path d="M3 3l14 14M17 3L3 17"/>'),
        "mas": (26, "0 0 26 8", '<path d="M4 4h.01M13 4h.01M22 4h.01" stroke-width="4"/>'),
    }[nombre]
    _, _, w, h = map(float, caja.split())
    alto = {"volver": 18, "sigue": 16, "listo": 18, "cerrar": 18, "mas": 8}.get(nombre, alto)
    return f'<svg aria-hidden="true" width="{round(w * alto / h)}" height="{alto}" viewBox="{caja}" fill="none" stroke="{color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display: block; flex: none">{d}</svg>'


# ---------- textos ----------
def h1(t, tam=34, mas=""):
    alto = {34: 40, 30: 36, 26: 32}[tam]
    return f'<h1 style="margin: 0; font-size: {tam}px; line-height: {alto}px; font-weight: 500; text-wrap: pretty{"; " + mas if mas else ""}">{t}</h1>'


def p(t, tam=17, color=CELESTE, mas=""):
    return f'<p style="margin: 0; font-size: {tam}px; line-height: {round(tam * 1.36)}px; color: {color}; text-wrap: pretty{"; " + mas if mas else ""}">{t}</p>'


# ---------- botones ----------
CENTRO = "box-sizing: border-box; display: flex; align-items: center; justify-content: center; text-align: center; text-wrap: balance; text-decoration: none"


def boton(t, a=None, tipo="principal", icon="", mas="", quieto=False):
    estilo = {
        "principal": f"min-height: 62px; padding: 8px 16px; border: 0; border-radius: {RADIO}px; background: {AMARILLO}; color: {HONDO}; font-size: 21px; line-height: 26px; font-weight: 500",
        "borde": f"min-height: 56px; padding: 6px 12px; border: {TRAZO} {CELESTE}; border-radius: {RADIO}px; background: transparent; color: {TINTA}; font-size: 19px; line-height: 24px",
        "texto": f"min-height: 52px; padding: 4px 6px; border: 0; background: transparent; color: {TINTA}; font-size: 18px; line-height: 24px; text-decoration: underline; text-underline-offset: 5px; text-decoration-thickness: 1px",
        "peligro": f"min-height: 62px; padding: 8px 16px; border: 0; border-radius: {RADIO}px; background: {AVISO}; color: {HONDO}; font-size: 21px; line-height: 26px; font-weight: 500",
        "espera": f"min-height: 62px; padding: 8px 16px; border: {TRAZO} {LAPIZ}; border-radius: {RADIO}px; background: {HONDO}; color: {CELESTE}; font-size: 21px; line-height: 26px; font-weight: 500",
    }[tipo]
    orden = CENTRO if tipo != "texto" else CENTRO.replace("; text-decoration: none", "")
    estilo = f"{orden}; {estilo}{'; gap: 14px' if icon else ''}{'; ' + mas if mas else ''}"
    if a:
        return f'<a href="{a}.html" style="{estilo}">{icon}{t}</a>'
    return f'<button{" disabled" if quieto else ""} style="{estilo}">{icon}{t}</button>'


def fila(*botones, gap=12):
    return f'<div style="display: flex; gap: {gap}px">{"".join(botones)}</div>'


def pila(*cosas, gap=12, mas=""):
    return f'<div style="display: flex; flex-direction: column; gap: {gap}px{"; " + mas if mas else ""}">{"".join(cosas)}</div>'


# ---------- partes de la pantalla ----------
def cabeza(volver=None, a=None, centro="", derecha="", alto=100):
    izq = f'<a href="{a}.html" style="flex: 0 1 auto; min-width: 44px; display: flex; align-items: center; gap: 10px; height: 46px; color: {TINTA}; text-decoration: none; font-size: 19px">{icono("volver", TINTA)}<span style="{UNA_LINEA}">{volver}</span></a>' if volver else "<span></span>"
    return f'<div style="flex: none; box-sizing: border-box; height: {alto}px; padding: 54px {BORDE}px 0; display: flex; align-items: center; justify-content: space-between; gap: 14px">{izq}{centro}{derecha}</div>'


def dato(t):
    return f'<span style="flex: none; font-size: 17px; color: {CELESTE}">{t}</span>'


def pestanas(opciones, cual):
    """Opciones a la vista; la elegida, en blanco y subrayada."""
    r = ""
    for i, o in enumerate(opciones):
        t, a = o if isinstance(o, tuple) else (o, None)
        si = i == cual
        estilo = f"box-sizing: border-box; display: flex; align-items: center; justify-content: center; height: 46px; min-width: 46px; padding: 0; border: 0; background: transparent; text-decoration: none; font-size: 17px; color: {TINTA if si else CELESTE}; font-weight: {600 if si else 400}{f'; box-shadow: inset 0 -3px 0 {TINTA}' if si else ''}"
        r += f'<a href="{a}.html" style="{estilo}">{t}</a>' if a else f'<button aria-pressed="{str(si).lower()}" style="{estilo}">{t}</button>'
    return f'<div style="flex: none; display: flex; gap: 18px">{r}</div>'


def pie(*cosas, gap=12, arriba=16, linea=False):
    return f'<div style="flex: none; box-sizing: border-box; padding: {arriba}px {BORDE}px {ABAJO}px; display: flex; flex-direction: column; gap: {gap}px{f"; border-top: 1px solid {LAPIZ}" if linea else ""}">{"".join(cosas)}</div>'


def medio(*cosas, gap=12, arriba=0, mas="", rueda=False):
    """Lo que va entre la cabeza y el pie. Con `rueda` se desplaza."""
    return f'<div style="flex: 1; min-height: 0; box-sizing: border-box; padding: {arriba}px {BORDE}px 0; display: flex; flex-direction: column; gap: {gap}px{"; overflow-y: auto" if rueda else ""}{"; " + mas if mas else ""}">{"".join(cosas)}</div>'


def lamina(w, h, dibujo, dice, mas="", caja=None):
    """Un dibujo. `dice` es lo que lee el teléfono en voz alta; vacío si es adorno."""
    voz = f'role="img" aria-label="{dice}"' if dice else 'aria-hidden="true"'
    return f'<svg {voz} width="{w}" height="{h}" viewBox="{caja or f"0 0 {w} {h}"}" style="display: block; flex: none{"; " + mas if mas else ""}">{dibujo}</svg>'


def cifra(t, x, y, ancho=200, tam=62, color=AMARILLO, mas=""):
    """El número que se está midiendo, puesto sobre el dibujo donde va a quedar impreso."""
    return f'<div style="position: absolute; left: {x:g}px; top: {y:g}px; width: {ancho}px; text-align: center; font-size: {tam}px; line-height: {tam + 8}px; font-weight: 600; color: {color}; letter-spacing: -1px; white-space: nowrap{"; " + mas if mas else ""}">{t}</div>'


TECLAS = [("1", 1, 1), ("2", 2, 1), ("3", 3, 1), ("4", 1, 2), ("5", 2, 2), ("6", 3, 2), ("7", 1, 3), ("8", 2, 3), ("9", 3, 3), (",", 1, 4), ("0", 2, 4), ("00", 3, 4)]


def teclado(a, listo="Listo", saltar=True, alto=None, numeros=None, salta=None, linea=False):
    """`numeros`: a dónde lleva tocar una tecla, para que al recorrerlo se vea el número escrito. `salta`: a dónde va Saltar."""
    tecla = f"border: 0; background: transparent; padding: 0; color: {TINTA}; font-size: 34px; font-weight: 400"
    r = "".join(f'<a href="{numeros}.html" style="{CENTRO}; {tecla}; grid-column: {c}; grid-row: {f}">{t}</a>' if numeros else f'<button style="{tecla}; grid-column: {c}; grid-row: {f}">{t}</button>' for t, c, f in TECLAS)
    r += f'<button aria-label="Borrar" style="{tecla}; grid-column: 4; grid-row: 1; display: flex; align-items: center; justify-content: center">{icono("borrar", TINTA)}</button>'
    if saltar:
        r += f'<a href="{salta or a}.html" style="{CENTRO}; {tecla}; grid-column: 4; grid-row: 2; font-size: 18px">Saltar</a>'
    r += f'<a href="{a}.html" style="{CENTRO}; grid-column: 4; grid-row: {3 if saltar else 2} / span {2 if saltar else 3}; margin: 6px 0 0; border-radius: {RADIO}px; background: {AMARILLO}; color: {HONDO}; font-size: 21px; font-weight: 500">{listo}</a>'
    tam = f"flex: none; height: {alto}px" if alto else "flex: 1"
    return f'<div style="{tam}; box-sizing: border-box; {f"border-top: 1px solid {LAPIZ}; " if linea else ""}padding: 8px {BORDE}px {ABAJO}px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(0, 1fr))">{r}</div>'


def rotulo(*celdas, columnas=None):
    """Datos en celdas, como el rótulo de una lámina. Cada celda: (nombre, valor), o (nombre, valor, campo o enlace, ejemplo)."""
    r = ""
    for i, c in enumerate(celdas):
        nombre, valor, *extra = c
        que, ejemplo = (extra + [None, ""])[:2] if len(extra) < 2 else extra
        ejemplo = f' placeholder="{ejemplo}"' if ejemplo else ""
        borde = f"; border-left: 1px solid {CELESTE}" if i and columnas else f"; border-top: 1px solid {CELESTE}" if i else ""
        et = f"font-size: 14px; line-height: 18px; color: {CELESTE}"
        val = f"font-size: {17 if columnas else 21}px; line-height: {22 if columnas else 28}px; color: {TINTA}"
        base = f"box-sizing: border-box; display: block; padding: {'7px 12px' if columnas else '9px 14px 10px'}{borde}"
        if que and que.startswith("campo"):
            tipo = que.split(":")[1] if ":" in que else "text"
            campo = f'<label style="{base}"><span style="display: block; {et}">{nombre}</span><input type="{tipo}" value="{valor}"{ejemplo} style="box-sizing: border-box; display: block; width: 100%; height: 30px; margin: 0; padding: 0; border: 0; background: transparent; {val}"></label>'
            if tipo == "password":
                campo = f'<div style="position: relative">{campo}<button aria-label="Ver la clave" style="{CENTRO}; position: absolute; right: 4px; top: 8px; width: 56px; height: 50px; padding: 0; border: 0; background: {FONDO}; color: {TINTA}; font-size: 17px; text-decoration: underline; text-underline-offset: 5px; text-decoration-thickness: 1px">Ver</button></div>'
            r += campo
        elif que:
            r += f'<a href="{que}.html" style="{base}; text-decoration: none; position: relative"><span style="display: block; {et}">{nombre}</span><span style="display: block; {val}">{valor}</span><span style="position: absolute; right: 14px; top: 26px">{icono("sigue", CELESTE)}</span></a>'
        else:
            r += f'<div style="{base}; min-width: 0"><div style="{et}">{nombre}</div><div style="{val}; {UNA_LINEA}">{valor}</div></div>'
    forma = f"display: grid; grid-template-columns: {columnas}" if columnas else ""
    return f'<div style="{forma}">{r}</div>'


def caja(*cosas, color=LAPIZ, mas=""):
    return f'<div style="box-sizing: border-box; border: {TRAZO} {color}; border-radius: {RADIO}px{"; " + mas if mas else ""}">{"".join(cosas)}</div>'


def cartel(t, *botones, icon="aviso", color=AVISO, mas=""):
    """Algo que hay que saber. El color nunca va solo: lleva ícono y lo dice con palabras."""
    cuerpo = f'<div style="display: flex; gap: 12px; align-items: flex-start">{icono(icon, color)}<p style="margin: 0; font-size: 17px; line-height: 23px; color: {TINTA}; text-wrap: pretty">{t}</p></div>'
    return f'<div role="status" style="box-sizing: border-box; padding: 14px 16px; border: {TRAZO} {color}; border-radius: {RADIO}px; background: {HONDO}; display: flex; flex-direction: column; gap: 10px{"; " + mas if mas else ""}">{cuerpo}{"".join(botones)}</div>'


def hoja(titulo, *cosas, cerrar=None, gap=12, nota=""):
    """Hoja que sube desde abajo sobre la pantalla, que queda oscura."""
    arriba = f'<div style="display: flex; align-items: center; justify-content: space-between; gap: 12px{"; margin-right: -13px" if cerrar else ""}">{h1(titulo, 26)}'
    if cerrar:
        arriba += f'<a href="{cerrar}.html" aria-label="Cerrar" style="{CENTRO}; flex: none; width: 46px; height: 46px">{icono("cerrar", TINTA)}</a>'
    arriba += "</div>"
    if nota:
        arriba += p(nota)
    tapa = f'<a href="{cerrar}.html" aria-label="Cerrar" style="position: absolute; inset: 0; {VELO}"></a>' if cerrar else '<div style="position: absolute; inset: 0; {VELO}"></div>'
    return f'{tapa}<div role="dialog" aria-label="{titulo}" style="position: absolute; left: 0; right: 0; bottom: 0; box-sizing: border-box; padding: 20px {BORDE}px {ABAJO}px; background: {HONDO}; border-top: {TRAZO} {CELESTE}; display: flex; flex-direction: column; gap: {gap}px">{arriba}{"".join(cosas)}</div>'


def renglon(t, derecha="", a=None, alto=56, color=TINTA, peso=400, sangria=0, primero=False, mas=""):
    """Una línea de una lista, separada por una raya fina."""
    estilo = f"box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: {alto}px; padding: 6px 0 6px {sangria}px; border: 0; {'' if primero else f'border-top: 1px solid {LAPIZ}66; '}background: transparent; color: {color}; text-align: left; text-decoration: none; font-size: 19px; line-height: 25px; font-weight: {peso}{'; ' + mas if mas else ''}"
    dentro = f"<span>{t}</span>{derecha}"
    if a:
        return f'<a href="{a}.html" style="{estilo}">{dentro}</a>'
    return f'<button style="{estilo}">{dentro}</button>'
