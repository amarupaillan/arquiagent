"""Todas las frases de la parte D, en un solo lugar. Las pantallas las toman de aquí y `python3 textos.py` escribe `../textos.md`."""
import re
from pathlib import Path

# clave: (frase, cuándo o dónde, ¿la dice también la voz?)
FRASES = {
    "Permiso de la cámara": {
        "permiso.titulo": ("El teléfono te va a pedir permiso para la cámara", "antes de que pregunte el sistema, solo la primera vez", 0),
        "permiso.texto": ("Caminas por la cocina y las fotos se sacan solas. Quedan guardadas en este teléfono, sin tu ubicación.", "siempre", 0),
        "permiso.subida": ("Para armar el 3D se suben a la cuenta del estudio. Antes te pregunto.", "se agrega solo si subir fotos está encendido", 0),
        "permiso.seguir": ("Seguir", "botón: abre la pregunta del sistema", 0),
        "permiso.ahora_no": ("Ahora no", "botón: vuelve a la pieza", 0),
        "negado.titulo": ("La cámara está bloqueada", "el permiso está negado", 0),
        "negado.texto": ("Sin ella no puedo sacar las fotos. Préndela en los Ajustes del teléfono y vuelve: sigues donde ibas.", "el permiso está negado", 0),
        "negado.ajustes": ("Abrir los Ajustes del teléfono", "botón", 0),
        "negado.volver": ("Volver a la pieza", "botón", 0),
    },
    "Sacar las fotos": {
        "captura.camina": ("Camina despacio", "título, mientras saca fotos", 0),
        "captura.camina_como": ("Junto a los muros, mirando el muro del frente. Las fotos salen solas.", "al empezar", 1),
        "captura.piso": ("Baja un poco el teléfono: falta el piso {lado}.", "los muros van bien y falta el piso", 1),
        "captura.vuelta": ("Te falta la vuelta {lado}.", "falta un lado entero", 1),
        "captura.esquinas": ("Acércate a las esquinas, una por una.", "la vuelta está completa y hay menos de {minimo} fotos", 1),
        "captura.numero": ("{n} fotos", "en el centro de la vuelta; con una, «1 foto»", 0),
        "captura.pausar": ("Pausar", "botón", 0),
        "captura.terminar": ("Terminar", "botón, disponible siempre", 0),
        "captura.completa": ("Ya está la vuelta", "título, cuando no falta nada", 1),
        "captura.completa_que": ("Tengo lo que necesito. Si quieres, repasa las esquinas.", "debajo de ese título", 0),
        "captura.ver": ("Ver las fotos", "botón amarillo, cuando no falta nada", 0),
        "captura.pausa": ("En pausa", "título, al pausar", 0),
        "captura.pausa_que": ("{n} fotos guardadas en este teléfono. {falta}", "debajo de ese título; {falta} es una de las tres frases de lo que falta", 0),
        "captura.a_medias": ("Quedaste en {n} fotos", "título, al volver después de cerrar la app", 0),
        "captura.a_medias_que": ("Están todas. Párate cerca de donde sacaste esta, la última, y sigue.", "debajo de ese título, con la última foto de fondo", 1),
        "captura.seguir": ("Seguir sacando", "botón amarillo", 0),
        "captura.salir": ("Seguir otro día", "botón: vuelve a la pieza y no borra nada", 0),
        "captura.llena": ("Llegué al máximo de {maximo} fotos. Con esto alcanza.", "se detiene sola", 1),
    },
    "Fotos que no se guardan": {
        "mala.movida": ("Esa salió movida y no la guardé. Camina más lento.", "movida", 1),
        "mala.oscura": ("Está muy oscuro para la foto. Prende una luz.", "oscura; se queda mientras siga oscuro", 1),
        "mala.quemada": ("Hay demasiada luz de frente. Gira un poco.", "quemada", 1),
        "mala.igual": ("Esa ya la tengo. Da un paso y sigue.", "casi igual a la anterior", 1),
        "mala.sin_espacio": ("El teléfono no tiene espacio para más fotos. Libera un poco y sigue: las {n} que llevas están guardadas.", "sin espacio; pasa sola a pausa", 1),
        "mala.camara": ("Otra app está usando la cámara. Ciérrala y toca Seguir sacando.", "la cámara se cortó; pasa sola a pausa", 0),
    },
    "Revisar las fotos": {
        "revisar.titulo": ("{n} fotos", "título", 0),
        "revisar.texto": ("Con esto se puede armar el 3D. Si en alguna sale una persona, tócala y bórrala.", "no falta nada", 0),
        "revisar.falta": ("Puedo armar el 3D, pero puede salir incompleto. {falta}", "falta algo", 0),
        "revisar.pocas": ("Son muy pocas para armar el 3D. Faltan unas {cuantas}.", "hay menos de {minimo}; no aparece el botón de armar", 0),
        "revisar.armar": ("Subir las fotos y armar el 3D", "botón amarillo", 0),
        "revisar.a_donde": ("Suben a la cuenta del estudio, sin tu ubicación.", "sobre el botón", 0),
        "revisar.mas": ("Sacar más fotos", "botón; en amarillo si faltan", 0),
        "revisar.borrar": ("Borrar esta foto", "botón, con la foto abierta", 0),
        "revisar.borrada": ("Borré 1 foto.", "cartel, junto a Deshacer", 0),
        "apagada.texto": ("Subir fotos está apagado. Las {n} quedan guardadas en este teléfono. El 3D se arma cuando se encienda.", "subir fotos está apagado", 0),
        "apagada.guardar": ("Guardar y volver", "botón amarillo, con la subida apagada", 0),
        "apagada.ejemplo": ("Ver el 3D de la cocina de ejemplo", "botón, con la subida apagada", 0),
    },
    "Mientras se arma": {
        "armando.titulo": ("Armando el 3D…", "título, con todas las fotos arriba", 0),
        "armando.texto": ("Las fotos ya subieron. Puedes salir: esto sigue solo.", "debajo de ese título", 1),
        "armando.anotar": ("Anotar una medida", "botón amarillo", 0),
        "armando.anotar_por_que": ("Mientras estés en la cocina, mide algo largo: un muro o un mesón. Con eso le doy el tamaño.", "encima del botón", 1),
        "armando.anotada": ("Anotado: {referencia}, {largo} m. Cuando esté el 3D me muestras sus dos extremos.", "ya anotó una; reemplaza a la frase anterior", 1),
        "armando.salir": ("Volver a la pieza", "botón", 0),
        "paso.subir": ("Subir las fotos", "paso 1", 0),
        "paso.forma": ("Armar la forma", "paso 2", 0),
        "paso.equipos": ("Reconocer los equipos", "paso 3", 0),
        "paso.va": ("{van} de {n}", "a la derecha del paso 1, mientras sube", 0),
        "subiendo.titulo": ("Subiendo las fotos…", "título, mientras suben", 0),
        "subiendo.texto": ("Deja Levanta abierta hasta que terminen.", "debajo de ese título", 0),
        "senal.titulo": ("Las fotos esperan señal", "título, sin señal", 1),
        "senal.texto": ("Subieron {van} de {n}. Las demás están guardadas en este teléfono. Abre Levanta con señal y sigue desde ahí.", "debajo de ese título", 0),
        "senal.probar": ("Probar de nuevo", "botón", 0),
        "fallo.forma": ("No pude armar la forma: a las fotos les falta juntarse entre sí. Da otra vuelta, más lento. Las que tienes sirven.", "no se pudo reconstruir", 1),
        "fallo.sesion": ("Tu cuenta se cerró. Entra de nuevo: las fotos siguen en este teléfono.", "se venció la sesión al subir", 0),
    },
    "El tamaño": {
        "tamano.pregunta": ("¿Qué datos tienes para referenciarme?", "título, el 3D está listo y no hay referencia", 1),
        "tamano.pregunta_que": ("Ya tengo la forma, pero no el tamaño. Dame una medida que conozcas. Mientras más larga, mejor.", "debajo de ese título", 1),
        "tamano.tengo": ("Tengo una medida", "botón amarillo, si no hay referencia", 0),
        "tamano.no_tengo": ("No tengo ninguna", "botón", 0),
        "tamano.uso": ("Estoy usando {referencia} como referencia. Con eso, {muro} mide unos {largo} m, con un error de unos {error} cm.", "hay una referencia", 1),
        "tamano.uso_varias": ("Estoy usando {referencia} y {otra}. Con eso, {muro} mide unos {largo} m, con un error de unos {error} cm.", "hay dos o más; con más de dos, {otra} es «{n} medidas más»", 1),
        "tamano.mejor": ("Tengo una medida mejor", "botón amarillo; corta la voz de inmediato", 0),
        "tamano.seguir": ("Seguir con este tamaño", "botón: va al mapa", 0),
        "sello.sin": ("Sin tamaño todavía", "sello, no hay referencia", 0),
        "sello.uso": ("Referencia: {referencia}, {largo_ref} m", "sello, hay referencia", 0),
        "sello.provisional": ("Tamaño provisional", "sello, siempre que la escala sea provisional", 0),
        "provisional.voz": ("Esto es provisional. Supuse que la puerta mide {largo_ref} m, como una común. {muro} daría {largo} m, pero puede fallar en {error} cm.", "se usa un tamaño típico", 1),
        "provisional.seguir": ("Seguir con lo provisional", "botón: va al mapa, que mantiene el sello", 0),
        "cambio.voz": ("Listo, ahora uso {referencia}. {muro} pasó de {antes} a {largo} m, y el error bajó de {error_antes} a {error} cm.", "un dato nuevo mejoró el tamaño", 1),
        "cambio.igual": ("Tu medida calza: {muro} sigue en {largo} m, y el error bajó de {error_antes} a {error} cm.", "el cambio es de menos de 1 cm", 1),
        "cambio.antes": ("Antes", "columna", 0),
        "cambio.ahora": ("Ahora", "columna", 0),
        "cambio.error": ("Error", "renglón", 0),
        "cambio.seguir": ("Seguir", "botón amarillo: va al mapa", 0),
        "cambio.deshacer": ("Deshacer", "botón: vuelve al tamaño de antes", 0),
        "cambio.otra": ("Tengo otra medida", "botón", 0),
        "choque.titulo": ("Dos medidas no calzan", "título", 1),
        "choque.texto": ("{referencia} mide {largo_ref} m, y con eso {muro} daría {largo}. Pero anotaste {anotado}. ¿Cuál mides de nuevo?", "debajo de ese título", 1),
        "choque.medir": ("Medir de nuevo {cual}", "dos botones; en amarillo, la que más conviene revisar", 0),
        "choque.despues": ("Verlo después", "botón: queda el tamaño de antes, con un aviso en el mapa", 0),
        "choque.pendiente": ("Hay dos medidas que no calzan. Sigo con el tamaño de antes.", "cartel, después de Verlo después", 0),
        "hoja.titulo": ("Pon una hoja carta en el piso", "título, la persona no tiene ninguna medida", 1),
        "hoja.texto": ("Junto a un muro, bien estirada. Sácale unas fotos y con ella calculo el tamaño. Una medida más larga sirve más.", "debajo de ese título", 1),
        "hoja.camara": ("Sacarle fotos a la hoja", "botón amarillo: vuelve a la cámara", 0),
        "hoja.puerta": ("Usar una puerta común por ahora", "botón: tamaño provisional. Solo si el 3D tiene una puerta", 0),
        "hoja.horno": ("Veo {equipo}, pero no sé cuánto mide. Dime una medida que conozcas.", "reemplaza a la pregunta si reconoció un equipo sin ficha", 1),
        "hoja.placa": ("Muéstrame la placa de {equipo}.", "solo cuando exista quien la lea; hasta entonces no aparece", 1),
    },
    "Tengo una medida mejor": {
        "que.titulo": ("¿Qué mediste?", "título de la hoja", 0),
        "que.texto": ("Mientras más largo, mejor.", "debajo de ese título", 0),
        "que.muro": ("Otro muro", "opción", 0),
        "que.vano": ("Una puerta o una ventana", "opción", 0),
        "que.hoja": ("Una hoja carta en el piso", "opción; ya trae 27,9 cm y no pide escribir", 0),
        "que.otra": ("Otra cosa", "opción", 0),
        "que.sin_nombre": ("Un mueble de ≈ {largo} m", "opción, si todavía no se sabe qué es", 0),
        "que.aprox": ("≈ {largo}", "a la derecha de cada cosa; sin tamaño no aparece", 0),
        "tocar.primero": ("Toca un extremo", "título, no hay ninguno marcado", 1),
        "tocar.segundo": ("Toca el otro extremo", "título, falta uno", 1),
        "tocar.texto": ("Justo donde pusiste la huincha o el láser. Con dos dedos lo giras.", "debajo de los dos títulos", 0),
        "tocar.largo": ("Usar todo el largo", "botón: marca los dos extremos solo", 0),
        "tocar.deshacer": ("Mover el primero", "botón, con uno marcado", 0),
        "tocar.otra": ("Elegir otra cosa", "botón", 0),
        "tocar.cerca": ("Los dos extremos están casi juntos. Toca el otro más lejos.", "error", 1),
        "tocar.nada": ("Ahí no hay nada. Toca un borde del dibujo.", "error", 0),
        "escribir.titulo": ("{cosa}, de punta a punta", "título", 0),
        "escribir.texto": ("En el 3D, ≈ {largo}", "debajo de ese título, si ya hay tamaño", 0),
        "escribir.sin": ("¿Cuánto mide?", "debajo de ese título, si no hay tamaño", 0),
        "escribir.laser": ("Láser", "pestaña", 0),
        "escribir.huincha": ("Huincha", "pestaña", 0),
        "escribir.sabia": ("Ya la sabía", "pestaña, la elegida la primera vez", 0),
        "escribir.listo": ("Listo", "tecla amarilla", 0),
        "escribir.leido": ("= {largo} m", "si escribió sin coma, en el segundo renglón", 0),
        "escribir.rango": ("Va entre 0,05 y 60 m", "error, con el número en coral", 0),
        "escribir.vacio": ("Escribe la medida", "tocó Listo sin escribir", 0),
        "escribir.raro": ("¿{largo} m? En el 3D salía cerca de {antes}.", "difiere más de 30 % de lo que salía: pregunta antes de usarla", 0),
        "escribir.raro_si": ("Está bien, mide {largo}", "botón", 0),
        "escribir.corregir": ("Corregir", "botón amarillo", 0),
    },
    "La voz y el modo de prueba": {
        "voz.apagar": ("Apagar la voz", "nombre del botón de sonido, para lector de pantalla", 0),
        "voz.prender": ("Prender la voz", "el mismo botón, con la voz apagada", 0),
        "ejemplo.entrar": ("Probar sin cuenta", "botón de texto que se agrega en Entrar", 0),
        "ejemplo.inicio": ("Probar con la cocina de ejemplo", "botón de texto que se agrega en Inicio", 0),
        "ejemplo.sello": ("Ejemplo", "en la cabeza, en todas las pantallas del modo de prueba", 0),
    },
}
PLANAS = {k: v for g in FRASES.values() for k, v in g.items()}
EN_VOZ_ALTA = [
    ("La vuelta", "{n} fotos. Muros: {m} de 12 lados. Piso: {p} de 12 lados. {falta}"),
    ("El 3D, sin tamaño", "La cocina en tres dimensiones: {muros} muros, {vanos} entre puertas y ventanas, {equipos} equipos. Sin tamaño todavía"),
    ("El 3D, con tamaño", "Lo mismo, y después cada muro por separado: «Muro F, aproximado, 5,02 metros»"),
    ("Los dos extremos", "Extremo 1, marcado. Extremo 2, sin marcar. «Usar todo el largo» los marca sin tocar el dibujo"),
    ("Una foto", "Foto {i} de {n}"),
]
HUECOS = [
    ("{referencia}, {otra}", "con artículo y en minúscula; con mayúscula si empieza la frase", "el horno, el mesón, el muro F"),
    ("{cosa}, {cual}", "{cosa} sin artículo y con mayúscula; {cual} con artículo", "Mesón · el mesón"),
    ("{muro}", "siempre el más largo de la pieza", "el muro F"),
    ("{largo}, {antes}, {anotado}, {largo_ref}", "metros, con coma y dos decimales", "5,02"),
    ("{error}, {error_antes}", "centímetros, entero, redondeado hacia arriba y nunca 0", "3"),
    ("{n}, {van}, {cuantas}", "entero", "64"),
    ("{lado}", "según hacia dónde mira la persona", "a la derecha, a la izquierda, detrás de ti"),
    ("{falta}", "una de `captura.vuelta`, `captura.piso` o `captura.esquinas`, en ese orden", "Te falta la vuelta a la derecha."),
    ("{minimo}, {maximo}", "constantes de la app: 60 y 150", "60"),
    ("{equipo}", "con artículo indefinido, y con «del» o «de la» en la placa", "un horno"),
]


def t(clave, **h):
    frase = PLANAS[clave][0]
    faltan = set(re.findall(r"{(\w+)}", frase)) ^ set(h)
    assert not faltan, (clave, faltan)
    r = frase.format(**h)
    return re.sub(r"(^|[.?:] )(\w)", lambda m: m[1] + (m[2].upper() if m[1] != ": " else m[2]), r).strip()


if __name__ == "__main__":
    s = """# Textos

Todas las frases de la parte D. La app las tiene en **un solo archivo**, con estas mismas claves, y ninguna sale de la IA (AC-D8). Se escriben tal cual.

Lo escribe `fuente/textos.py`: se corrige allá, no acá. Las pantallas aprobadas que no cambian (Entrar, Inicio, Pieza nueva, Mapa) siguen en su propio `textos.md`.

## Los huecos

| Hueco | Cómo se llena | Ejemplo |
|---|---|---|
"""
    s += "".join(f"| `{a}` | {b} | {c} |\n" for a, b, c in HUECOS)
    s += """
La primera letra de cada frase va en mayúscula, también después de un punto y aunque empiece con un hueco. Con 1, en singular: «1 foto».

**La voz** lee lo mismo que está escrito, con dos cambios: «m» y «cm» se dicen «metros» y «centímetros», y 5,02 se dice «cinco coma cero dos». Las que habla llevan 🔊.
"""
    for g, frases in FRASES.items():
        s += f"\n## {g}\n\n| Clave | Frase | Cuándo | Voz |\n|---|---|---|---|\n" + "".join(f"| `{k}` | {f} | {c} | {'🔊' if v else ''} |\n" for k, (f, c, v) in frases.items())
    s += "\n## Lo que lee el lector de pantalla\n\n| Dibujo | Qué dice |\n|---|---|\n" + "".join(f"| {a} | {b} |\n" for a, b in EN_VOZ_ALTA)
    (Path(__file__).parent.parent / "textos.md").write_text(s)
