"""Las pantallas de la parte D. `python3 pantallas.py` escribe `html/`; `ver.py` las revisa y las fotografía."""
import math

from base import *
from escena import Tresd, camara, letrero, trazo
from textos import t

LEJOS = ((4.4, .9, 1.5), (.6, 3.2, 1.0))  # el horno y la cocina
ESQUINA = ((2.6, 2.2, 1.5), (5, .2, .9))  # la ventana y la esquina E-F
MESON = ((1.2, 2.7, 1.5), (3.2, 0, .7))
FALTA = t("captura.piso", lado="a la derecha")
HORNO, MES, F_ = "el horno", "el mesón", "el muro F"
DOS = lambda a, b, la=None, lb=None: fila(boton(a, la, "texto", mas="flex: 1"), boton(b, lb, "texto", mas="flex: 1"))


def redondo(ic, nombre, a=None, mas=""):
    return f'<{"a href=" + chr(34) + a + ".html" + chr(34) if a else "button"} aria-label="{nombre}" style="{CENTRO}; flex: none; width: 46px; height: 46px; padding: 0; border: {TRAZO} {CELESTE}; border-radius: 23px; background: {HONDO}; {mas}">{icono(ic, TINTA, 22)}</{"a" if a else "button"}>'


def voz(frase, tam=19, a=None):
    """Lo que dice la app, siempre escrito, con el botón que la calla."""
    return f'<div role="status" style="box-sizing: border-box; padding: 12px 12px 12px 16px; border: {TRAZO} {LAPIZ}; border-radius: {RADIO}px; background: {HONDO}; display: flex; gap: 12px; align-items: flex-start"><p style="margin: 0; flex: 1; font-size: {tam}px; line-height: {round(tam * 1.32)}px; color: {TINTA}; text-wrap: pretty">{frase}</p>{redondo("voz", t("voz.apagar"))}</div>'


def sello(texto, tipo):
    """Cómo está el tamaño. Siempre a la vista: rayado mientras no sea real."""
    borde = {"sin": f"1.5px dashed {CELESTE}", "provisional": f"2px dashed {AVISO}", "uso": f"{TRAZO} {CELESTE}"}[tipo]
    ic = icono("aviso", AVISO, 18) if tipo == "provisional" else ""
    return f'<div style="align-self: flex-start; box-sizing: border-box; min-height: 32px; padding: 4px 12px; border: {borde}; border-radius: {RADIO}px; background: {HONDO}; display: flex; align-items: center; gap: 8px; font-size: 17px; line-height: 22px; color: {TINTA}">{ic}<span>{texto}</span></div>'


def vuelta(muros, piso, n, falta=None, r=64):
    """Doce lados vistos desde arriba. Anillo de afuera, los muros; el de adentro, el piso. `falta`: (anillo, lados)."""
    c = r + 6; s = ""

    def gajo(i, r0, r1, relleno, borde, w=1.4):
        a0, a1 = (math.radians(i * 30 - 105 + d) for d in (2.2, 27.8))
        q = [(c + rr * math.cos(a), c + rr * math.sin(a)) for rr, a in ((r1, a0), (r1, a1), (r0, a1), (r0, a0))]
        return f'<path d="M{q[0][0]:.1f} {q[0][1]:.1f}A{r1} {r1} 0 0 1 {q[1][0]:.1f} {q[1][1]:.1f}L{q[2][0]:.1f} {q[2][1]:.1f}A{r0} {r0} 0 0 0 {q[3][0]:.1f} {q[3][1]:.1f}Z" fill="{relleno}" stroke="{borde}" stroke-width="{w}" stroke-linejoin="round"/>'
    for anillo, hechos, r0, r1 in (("muros", muros, r - 15, r), ("piso", piso, r - 32, r - 18)):
        for i in range(12):
            toca = falta and falta[0] == anillo and i in falta[1]
            s += gajo(i, r0, r1, "none" if toca or i not in hechos else CELESTE, AMARILLO if toca else CELESTE if i in hechos else LAPIZ, 2.4 if toca else 1.4)
    s += letrero(c, c + 9, str(n), TINTA, 26, 600)
    dice = f"{n} fotos. Muros: {len(muros)} de 12 lados. Piso: {len(piso)} de 12 lados."
    return lamina(2 * c, 2 * c, s, dice)


A_MEDIAS = dict(muros=range(12), piso=(0, 6, 7, 8, 9, 10, 11), n=42, falta=("piso", (1, 2, 3)))


def captura(archivo, titulo, ver, cabezal, texto_, anillo, botones, globo=None, luz=1.0, quieta=False, alto=508, destello=False):
    capa = f'<div style="position: absolute; left: 0; top: 0; width: {W}px; height: {alto}px; {VELO}; opacity: .62"></div>' if quieta else ""
    if quieta:
        capa += f'<div style="position: absolute; left: 0; top: {alto // 2 - 44}px; width: {W}px; display: flex; justify-content: center"><div style="{CENTRO}; width: 88px; height: 88px; border: 2px solid {TINTA}; border-radius: 44px; background: {HONDO}">{icono("pausa", TINTA, 40)}</div></div>'
    if destello:  # el borde que se prende al guardar una foto
        capa += f'<div aria-hidden="true" style="position: absolute; left: 0; top: 0; box-sizing: border-box; width: {W}px; height: {alto}px; border: 4px solid {TINTA}"></div>'
    aviso_ = f'<div style="position: absolute; left: {BORDE}px; right: {BORDE}px; bottom: {H - alto + 16}px">{cartel(globo)}</div>' if globo else ""
    arriba = f'<div style="position: absolute; right: {BORDE}px; top: 58px">{redondo("voz", t("voz.apagar"))}</div>'
    tablero(archivo, titulo, f"""{lamina(W, alto, camara(W, alto, *ver, luz=luz), "Lo que ve la cámara")}{capa}{arriba}{aviso_}
<div style="flex: 1; box-sizing: border-box; padding: 16px {BORDE}px {ABAJO}px; display: flex; flex-direction: column; justify-content: space-between">
<div style="display: flex; gap: 12px; align-items: flex-start"><div style="flex: 1; display: flex; flex-direction: column; gap: 4px">{h1(cabezal, 30)}{p(texto_, color=TINTA)}</div>{vuelta(**anillo)}</div>
{pila(*botones, gap=6)}
</div>""")


PAUSAR = fila(boton(t("captura.pausar"), "02-capturar-pausa", "borde", icono("pausa", TINTA, 20), "flex: 1"), boton(t("captura.terminar"), "03-revisar", "texto", mas="flex: 1; min-height: 56px"))
SEGUIR = [boton(t("captura.seguir"), "02-capturar"), DOS(t("captura.salir"), t("captura.ver"), None, "03-revisar")]


# ---------------------------------------------------- 01 permiso
def permiso():
    s = f'<defs><clipPath id="m"><rect x="60" y="0" width="150" height="270" rx="20"/></clipPath></defs><g clip-path="url(#m)"><g transform="translate(60 0)">{camara(150, 270, *LEJOS)}</g></g><rect x="60" y="0" width="150" height="270" rx="20" fill="none" stroke="{TINTA}" stroke-width="3"/>'
    s = f'<g transform="translate(36 2)">{s}</g>'
    for i, x in enumerate((8, 296)): s += f'<path d="M{x + (24 if i else 14)} 100q{14 if i else -14} 36 0 72" fill="none" stroke="{CELESTE}" stroke-width="2" stroke-linecap="round"/>'
    return s


def p_permiso():
    tablero("01-permiso", "Antes de pedir la cámara", cabeza("Pieza nueva") + medio(lamina(342, 276, permiso(), "Un teléfono saca fotos de una cocina mientras alguien camina"), h1(t("permiso.titulo"), 30), p(t("permiso.texto") + " " + t("permiso.subida")), arriba=8, gap=14) + pie(boton(t("permiso.seguir"), "02-capturar"), boton(t("permiso.ahora_no"), None, "texto"), gap=6))


def p_negado():
    s = f'<g opacity=".3">{permiso()}</g><circle cx="171" cy="138" r="46" fill="{HONDO}" stroke="{AVISO}" stroke-width="2"/><g transform="translate(149 118) scale(1.7)" fill="none" stroke="{AVISO}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h5l2-3h6l2 3h5v13H3z"/><circle cx="13" cy="13" r="4"/><path d="M2 1l22 22"/></g>'
    tablero("01-permiso-negado", "Sin permiso de cámara", cabeza("Pieza nueva") + medio(lamina(342, 276, s, "Un teléfono con la cámara bloqueada"), h1(t("negado.titulo"), 30), p(t("negado.texto")), arriba=8, gap=14) + pie(boton(t("negado.ajustes")), boton(t("negado.volver"), None, "texto"), gap=6))


# ---------------------------------------------------- 02 capturar
def p_capturar():
    captura("02-capturar", "Sacando fotos", LEJOS, t("captura.camina"), FALTA, A_MEDIAS, [PAUSAR], destello=True)
    captura("02-capturar-foto-mala", "Una foto movida", MESON, t("captura.camina"), FALTA, A_MEDIAS, [PAUSAR], globo=t("mala.movida"))
    captura("02-capturar-oscura", "Muy oscuro", LEJOS, t("captura.camina"), FALTA, A_MEDIAS, [PAUSAR], globo=t("mala.oscura"), luz=.3)
    captura("02-capturar-pausa", "En pausa", MESON, t("captura.pausa"), t("captura.pausa_que", n=42, falta=FALTA), A_MEDIAS, SEGUIR, quieta=True)
    captura("02-capturar-a-medias", "Volver a una captura a medias", ESQUINA, t("captura.a_medias", n=42), t("captura.a_medias_que"), A_MEDIAS, SEGUIR, quieta=True, alto=490)
    captura("02-capturar-completa", "Ya está la vuelta", ESQUINA, t("captura.completa"), t("captura.completa_que"), dict(muros=range(12), piso=range(12), n=64), [boton(t("captura.ver"), "03-revisar"), boton(t("captura.pausar"), "02-capturar-pausa", "texto")])


def p_capturar_grande():
    alto = 300
    arriba = f'<div style="position: absolute; right: {BORDE}px; top: 58px">{redondo("voz", t("voz.apagar"))}</div>'
    tablero("02-capturar-letra-grande", "Sacando fotos, con la letra al máximo", lamina(W, alto, camara(W, alto, *LEJOS), "Lo que ve la cámara") + arriba + medio(
        f'<h1 style="margin: 0; font-size: 50px; line-height: 56px; font-weight: 500">{t("captura.numero", n=42)}</h1><p style="margin: 0; font-size: 44px; line-height: 52px">{FALTA}</p>',
        boton(t("captura.terminar"), "03-revisar", "texto", mas="flex: none; font-size: 44px; line-height: 50px; justify-content: flex-start; padding: 8px 0; margin-bottom: 24px"), gap=8, arriba=12, rueda=True)
        + pie(boton(t("captura.pausar"), "02-capturar-pausa", "borde", icono("pausa", TINTA, 34), "font-size: 46px; line-height: 54px; min-height: 76px"), linea=True))


# ---------------------------------------------------- 03 revisar
TOMAS = [LEJOS, ((3.9, .95, 1.5), (.4, 2.6, .9)), ((3.4, 1.0, 1.5), (.2, 2.2, .9)), ((2.8, 1.1, 1.5), (0, 3.2, .8)), ((2.2, 1.2, 1.5), (1.4, 4, 1.0)), MESON,
         ((1.2, 2.2, 1.5), (4, 0, .8)), ((1.3, 1.6, 1.5), (5, .6, 1.0)), ESQUINA, ((2.6, 1.8, 1.5), (5, 2.2, 1.0)), ((2.4, 1.4, 1.6), (4.6, 2.5, .9)), ((4.2, 1.9, 1.5), (1.2, 0, .8))]


def mosaico(filas):
    r = "".join(f'<button aria-label="Foto {i + 1} de 64" style="padding: 0; border: 0; background: transparent; height: 132px">{lamina(108, 132, camara(108, 132, *v), "")}</button>' for i, v in enumerate(TOMAS[:filas * 3]))
    return f'<div style="display: grid; grid-template-columns: repeat(3, 108px); gap: 9px; padding-bottom: 12px">{r}</div>'


def p_revisar():
    ab = medio(p(t("revisar.texto")), mosaico(4), gap=14, arriba=4, rueda=True)
    cab = cabeza("Cámara", "02-capturar-pausa") + f'<div style="flex: none; padding: 4px {BORDE}px 4px">{h1(t("revisar.titulo", n=64))}</div>'
    tablero("03-revisar", "Revisar las fotos", cab + ab + pie(p(t("revisar.a_donde"), color=TINTA, mas="margin-bottom: 6px"), boton(t("revisar.armar"), "04-armando"), boton(t("revisar.mas"), "02-capturar", "texto"), gap=6, linea=True))
    tablero("03-revisar-subida-apagada", "Subir fotos está apagado", cab + medio(cartel(t("apagada.texto", n=64), icon="aviso", color=CELESTE), mosaico(3), gap=14, arriba=4, rueda=True)
            + pie(boton(t("apagada.guardar")), boton(t("apagada.ejemplo"), "05-tamano-sin", "borde"), boton(t("revisar.mas"), "02-capturar", "texto"), gap=8, linea=True))


# ---------------------------------------------------- 04 armando
def pasos(van):
    """Tres pasos con visto, círculo que gira o vacío."""
    r = ""
    for i, (clave, dato_) in enumerate((("paso.subir", ""), ("paso.forma", ""), ("paso.equipos", ""))):
        hecho, ahora = i < van[0], i == van[0]
        marca = f'<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none">' + (f'<path d="M4 12l6 6L20 6" stroke="{TINTA}"/>' if hecho else f'<circle cx="12" cy="12" r="9" stroke="{LAPIZ}"/>' + (f'<path d="M12 3a9 9 0 0 1 9 9" stroke="{TINTA}" stroke-width="3"/>' if ahora and not van[1] else "")) + "</svg>"
        r += f'<div style="display: flex; align-items: center; gap: 12px; min-height: 44px; font-size: 19px; line-height: 24px; color: {TINTA if hecho or ahora else CELESTE}; font-weight: {500 if ahora else 400}">{marca}<span style="flex: 1">{t(clave)}</span><span style="font-weight: 400">{van[1] if ahora and van[1] else ""}</span></div>'
    return f'<div>{r}</div>'


def p_armando():
    v = Tresd(48, 78, 200)
    dib = v.puntos(1100, 1.0) + "".join(v.muro(i).replace("fill-opacity=\"0.55\"", "fill-opacity=\"0\"") for i in (0,))
    tablero("04-armando", "Armando el 3D", cabeza("Cocina", derecha=redondo("voz", t("voz.apagar"))) + f'<div style="flex: none; padding: 4px {BORDE}px 0">{h1(t("armando.titulo"))}<div style="margin-top: 4px">{p(t("armando.texto"))}</div></div>' + lamina(W, 266, dib, "Los puntos de la cocina van apareciendo") + medio(pasos((1, None)))
            + pie(p(t("armando.anotar_por_que"), color=TINTA, mas="margin-bottom: 6px"), boton(t("armando.anotar"), "06-medida-que"), boton(t("armando.salir"), None, "texto"), gap=6, linea=True))
    s = f'<g opacity=".45">{v.puntos(700, .7)}</g><circle cx="195" cy="136" r="48" fill="{HONDO}" stroke="{TINTA}" stroke-width="2"/><g transform="translate(169 110)">{icono("sin-senal", TINTA, 48)}</g>'
    tablero("04-armando-sin-senal", "Las fotos esperan señal", cabeza("Cocina", derecha=redondo("voz", t("voz.apagar"))) + lamina(W, 290, s, "") + medio(h1(t("senal.titulo"), 30), p(t("senal.texto", van=38, n=64)), pasos((0, t("paso.va", van=38, n=64))), arriba=4, gap=10) + pie(boton(t("armando.anotar"), "06-medida-que"), DOS(t("senal.probar"), t("armando.salir"), "04-armando"), gap=6))


# ---------------------------------------------------- 05 el tamaño
AF = (0, -.62)


def modelo(marcas=None, f=None, k=53, y0=214, color=CELESTE, frente=None, extra=""):
    v = Tresd(k, 76, y0)
    s = v.todo(marcas, frente=frente)
    if f: s += v.cota((0, 0), (5, 0), AF, f"<tspan font-weight=\"600\">F</tspan> ≈ {f}", color if frente else CELESTE, sube=19)
    return s + (extra(v) if extra else "")


def tag(v, p_, texto, ancho, color=CELESTE, dx=0, dy=-14):
    x, y = v.pt(*p_); x += dx; y += dy
    return f'<rect x="{x - ancho / 2:.1f}" y="{y - 17:.1f}" width="{ancho}" height="24" rx="3" fill="{HONDO}" stroke="{color}" stroke-width="1.3"/>' + letrero(x, y, texto, TINTA, 15, 500)


def pantalla_tamano(archivo, titulo, dibujo, dice, sello_, cuerpo, botones, alto=318):
    tablero(archivo, titulo, cabeza("Cocina", derecha="" if any("role=\"status\"" in c for c in cuerpo) else redondo("voz", t("voz.apagar"))) + f'<div style="flex: none; padding: 2px {BORDE}px 0; display: flex">{sello_}</div>' + lamina(W, alto, dibujo, dice) + medio(*cuerpo, gap=8) + pie(*botones, gap=6, arriba=10))


LA = "La cocina en tres dimensiones: 6 muros, 2 entre puertas y ventanas, 4 equipos. "


def p_tamano():
    pantalla_tamano("05-tamano-sin", "El 3D sin tamaño", modelo(y0=236), LA + "Sin tamaño todavía", sello(t("sello.sin"), "sin"),
                    [h1(t("tamano.pregunta"), 30), p(t("tamano.pregunta_que"), color=TINTA)], [boton(t("tamano.tengo"), "06-medida-que"), boton(t("tamano.no_tengo"), "05-tamano-hoja-carta", "texto")], alto=340)
    pantalla_tamano("05-tamano-en-uso", "El horno como referencia", modelo(y0=234, marcas={"horno": TINTA}, f="5,02", extra=lambda v: tag(v, (.4, 2, 1.7), "0,90", 46, TINTA)), LA + "Muro F, aproximado, 5,02 metros",
                    sello(t("sello.uso", referencia=HORNO, largo_ref="0,90"), "uso"), [voz(t("tamano.uso", referencia=HORNO, muro=F_, largo="5,02", error=3))], [boton(t("tamano.mejor"), "06-medida-que"), boton(t("tamano.seguir"), None, "texto")], alto=350)
    pantalla_tamano("05-tamano-provisional", "Tamaño provisional", modelo(y0=234, f="4,44"), LA + "Tamaño provisional. Muro F, aproximado, 4,44 metros",
                    sello(t("sello.provisional"), "provisional"), [voz(t("provisional.voz", largo_ref="0,80", muro=F_, largo="4,44", error=28))], [boton(t("tamano.tengo"), "06-medida-que"), boton(t("provisional.seguir"), None, "texto")], alto=350)


def p_cambio():
    fila_ = lambda a, b, c, tam=19, peso=500, color=TINTA, arriba=True: f'<div style="display: grid; grid-template-columns: 1fr 84px 84px; align-items: center; min-height: 36px; {f"border-top: 1px solid {LAPIZ}66" if arriba else ""}"><span style="font-size: {tam}px">{a}</span><span style="text-align: right; font-size: {tam}px; color: {CELESTE}">{b}</span><span style="text-align: right; font-size: {tam}px; font-weight: {peso}; color: {color}">{c}</span></div>'
    tabla = f'<div>{fila_("", t("cambio.antes"), t("cambio.ahora"), 17, 400, arriba=False).replace("min-height: 36px", "min-height: 26px")}{fila_("Muro F", "≈ 5,02", "≈ 5,00")}{fila_(t("cambio.error"), "3 cm", "1 cm")}</div>'
    pantalla_tamano("05-tamano-cambio", "Las medidas cambian", modelo(k=46, y0=203, marcas={"meson": TINTA}, f="5,00", extra=lambda v: tag(v, (2.6, .35, .9), "2,40", 46, TINTA, dy=-4)), LA + "Muro F, aproximado, 5,00 metros",
                    sello(t("sello.uso", referencia=MES, largo_ref="2,40"), "uso"), [tabla, voz(t("cambio.voz", referencia=MES, muro=F_, antes="5,02", largo="5,00", error_antes=3, error=1), 17)], [boton(t("cambio.seguir")), DOS(t("cambio.deshacer"), t("cambio.otra"), "05-tamano-en-uso", "06-medida-que")], alto=300)


def p_choque():
    dib = modelo(k=49, y0=217, marcas={"meson": AVISO}, frente=AVISO, extra=lambda v: v.cota((0, 0), (5, 0), AF, '<tspan font-weight="600">F 5,30</tspan>', AVISO, sube=19, w=1.6) + tag(v, (2.6, .35, .9), "2,40", 46, AVISO, dy=-4))
    tit = f'<div style="display: flex; gap: 12px; align-items: center">{icono("aviso", AVISO, 28)}{h1(t("choque.titulo"), 30)}</div>'
    tablero("05-tamano-no-calza", "Dos medidas no calzan", cabeza("Cocina", derecha=redondo("voz", t("voz.apagar"))) + lamina(W, 316, dib, "El mesón y el muro F, marcados: sus medidas no calzan entre sí")
            + medio(tit, p(t("choque.texto", referencia=MES, largo_ref="2,40", muro=F_, largo="5,00", anotado="5,30"), color=TINTA), gap=8) + pie(boton(t("choque.medir", cual=F_), "06-medida-escribir"), boton(t("choque.medir", cual=MES), "06-medida-escribir", "borde"), boton(t("choque.despues"), "05-tamano-en-uso", "texto"), gap=8))


def p_hoja():
    # una esquina del piso con la hoja junto al muro
    s = poli_(((0, 0), (390, 0), (390, 150), (0, 150)), HONDO) + trazo((0, 150), (390, 150), LAPIZ, 1.6) + trazo((0, 144), (390, 144), LAPIZ, 1.6)
    for x in range(-240, 700, 90): s += trazo((195 + (x - 195) * .62, 150), (x, 300), LAPIZ, .9, 'opacity=".6"')
    for y in (180, 222, 276): s += trazo((0, y), (390, y), LAPIZ, .9, 'opacity=".6"')
    q = ((128, 172), (262, 172), (282, 236), (108, 236))
    s += poli_(q, TINTA) + trazo((108, 254), (282, 254), CELESTE, 1.4) + "".join(trazo((x - 5, 259), (x + 5, 249), CELESTE, 2) for x in (108, 282))
    s += f'<rect x="156" y="243" width="78" height="22" fill="{FONDO}"/>' + letrero(195, 260, "27,9 cm", TINTA, 17, 500)
    tablero("05-tamano-hoja-carta", "Sin ninguna medida", cabeza("El 3D", "05-tamano-sin", derecha=redondo("voz", t("voz.apagar"))) + lamina(W, 300, s, "Una hoja carta estirada en el piso, junto a un muro") + medio(h1(t("hoja.titulo"), 30), p(t("hoja.texto"), color=TINTA), arriba=16, gap=8)
            + pie(boton(t("hoja.camara"), "02-capturar"), boton(t("hoja.puerta"), "05-tamano-provisional", "borde"), gap=12))


def poli_(q, color):
    return f'<polygon points="{" ".join(f"{x},{y}" for x, y in q)}" fill="{color}"/>'


def p_grande():
    g = "font-size: 46px; line-height: 52px; padding: 10px 12px"
    sello_ = f'<div style="box-sizing: border-box; padding: 6px 12px; border: 2px dashed {AVISO}; border-radius: {RADIO}px; background: {HONDO}; display: flex; flex-direction: column; gap: 6px; font-size: 44px; line-height: 50px">{icono("aviso", AVISO, 40)}<span>{t("sello.provisional")}</span></div>'
    tablero("05-tamano-letra-grande", "Tamaño provisional, con la letra al máximo", cabeza("Cocina", derecha=redondo("voz", t("voz.apagar"))) + medio(sello_, lamina(342, 230, f'<g transform="translate(-6 0)">{modelo(k=38, y0=170, f="4,44")}</g>', LA + "Tamaño provisional"), f'<p style="margin: 0; font-size: 44px; line-height: 52px; padding-bottom: 24px">{t("provisional.voz", largo_ref="0,80", muro=F_, largo="4,44", error=28)}</p>', boton(t("provisional.seguir"), None, "texto", mas="flex: none; font-size: 44px; line-height: 50px; justify-content: flex-start; text-align: left; padding: 8px 0 24px"), rueda=True, arriba=4)
            + pie(boton(t("tamano.tengo"), "06-medida-que", mas=g), linea=True))


# ---------------------------------------------------- 06 una medida mejor
def p_que():
    aprox = lambda x: f'<span style="flex: none; color: {CELESTE}; font-size: 17px">{t("que.aprox", largo=x)}</span>'
    filas = [("El muro F", aprox("5,02")), ("El mesón", aprox("2,41")), ("La campana", aprox("1,61")), (t("que.muro"), icono("sigue", CELESTE)), (t("que.vano"), icono("sigue", CELESTE)), (t("que.hoja"), aprox("0,28").replace("≈ 0,28", "27,9 cm")), (t("que.otra"), icono("sigue", CELESTE))]
    lista = "<div>" + "".join(renglon(a, b, "06-medida-tocar", primero=i == 0) for i, (a, b) in enumerate(filas)) + "</div>"
    fondo = cabeza("Cocina") + f'<div style="padding: 2px {BORDE}px 0; display: flex">{sello(t("sello.uso", referencia=HORNO, largo_ref="0,90"), "uso")}</div>' + lamina(W, 346, modelo(y0=234, marcas={"horno": TINTA}, f="5,02"), "")
    tablero("06-medida-que", "Qué mediste", fondo + hoja(t("que.titulo"), lista, cerrar="05-tamano-en-uso", nota=t("que.texto"), gap=6))


def de_cerca(y0, k=118, dos=True, x0=-104):
    """El mesón solo y grande, con los extremos que se pueden tocar."""
    v = Tresd(k, x0, y0, giro=-14, alto=30)
    s = trazo(v.pt(.3, 0), v.pt(4.6, 0), LAPIZ, 1.4) + v.bulto("meson", TINTA, 2.4, HONDO)
    return s, v.pt(1.4, 0, .9), v.pt(3.8, 0, .9), v


def marca(x, y, n, color, r=15):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{HONDO}" stroke="{color}" stroke-width="3"/>' + letrero(x, y + 6, n, TINTA, 17, 600)


def p_tocar():
    s, a, b, v = de_cerca(300)
    lx, ly, R = b[0] - 62, b[1] - 128, 60
    dentro = f'<g transform="translate({lx - b[0] * 2.2:.1f} {ly - b[1] * 2.2:.1f}) scale(2.2)">{v.bulto("meson", TINTA, 1.6, HONDO)}{trazo(v.pt(.3, 0), v.pt(4.6, 0), LAPIZ, 1)}</g>'
    lupa = f'<defs><clipPath id="l"><circle cx="{lx:.1f}" cy="{ly:.1f}" r="{R}"/></clipPath></defs><g clip-path="url(#l)"><circle cx="{lx:.1f}" cy="{ly:.1f}" r="{R}" fill="{FONDO}"/>{dentro}</g><circle cx="{lx:.1f}" cy="{ly:.1f}" r="{R}" fill="none" stroke="{AMARILLO}" stroke-width="3"/><circle cx="{lx:.1f}" cy="{ly:.1f}" r="7" fill="none" stroke="{AMARILLO}" stroke-width="3"/>'
    s += trazo(a, b, AMARILLO, 2, 'stroke-dasharray="6 6"') + marca(*a, "1", TINTA) + f'<circle cx="{b[0]:.1f}" cy="{b[1]:.1f}" r="26" fill="{AMARILLO}" fill-opacity=".18"/><circle cx="{b[0]:.1f}" cy="{b[1]:.1f}" r="7" fill="{AMARILLO}"/>' + lupa
    tablero("06-medida-tocar", "Tocar los dos extremos", cabeza("Cocina", "06-medida-que", derecha=redondo("voz", t("voz.apagar"))) + lamina(W, 424, s, "El mesón de cerca. Extremo 1, marcado. Extremo 2, sin marcar") + medio(h1(t("tocar.segundo"), 30), p(t("tocar.texto"), color=TINTA), gap=6, arriba=8)
            + pie(boton(t("tocar.largo"), "06-medida-escribir", "borde"), DOS(t("tocar.deshacer"), t("tocar.otra"), None, "06-medida-que"), gap=6))


def p_escribir():
    s, a, b, v = de_cerca(212, k=104, x0=-76)
    d = (0, -34); a2, b2 = (a[0], a[1] + d[1]), (b[0], b[1] + d[1])
    s += trazo(a, a2, AMARILLO, 1) + trazo(b, b2, AMARILLO, 1) + trazo(a2, b2, AMARILLO, 2) + "".join(trazo((x - 6, y + 6), (x + 6, y - 6), AMARILLO, 2.4) for x, y in (a2, b2)) + marca(*a, "1", TINTA, 12) + marca(*b, "2", TINTA, 12)
    cab = cabeza("Atrás", "06-medida-tocar", derecha=pestanas([t("escribir.laser"), t("escribir.huincha"), t("escribir.sabia")], 2))
    tablero("06-medida-escribir", "Escribir la medida", cab + f'<div style="position: relative; flex: none">{lamina(W, 280, s, "El mesón de cerca: su largo, entre los extremos 1 y 2, es lo que toca escribir")}{cifra("2,40", (a2[0] + b2[0]) / 2 - 75, 4)}</div>'
            + f'<div style="flex: none; padding: 4px {BORDE}px 0">{h1(t("escribir.titulo", cosa="Mesón"), 30)}<div style="margin-top: 4px">{p(t("escribir.texto", largo="2,41"))}</div></div>' + teclado("05-tamano-cambio", t("escribir.listo"), saltar=False))


if __name__ == "__main__":
    for x in SALIDA.glob("*.html"): x.unlink()
    for fn in (p_permiso, p_negado, p_capturar, p_capturar_grande, p_revisar, p_armando, p_tamano, p_cambio, p_choque, p_hoja, p_grande, p_que, p_tocar, p_escribir): fn()
