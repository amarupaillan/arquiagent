# Textos

Todas las frases de la parte D. La app las tiene en **un solo archivo**, con estas mismas claves, y ninguna sale de la IA (AC-D8). Se escriben tal cual.

Lo escribe `fuente/textos.py`: se corrige allá, no acá. Las pantallas aprobadas que no cambian (Entrar, Inicio, Pieza nueva, Mapa) siguen en su propio `textos.md`.

## Los huecos

| Hueco | Cómo se llena | Ejemplo |
|---|---|---|
| `{referencia}, {otra}` | con artículo y en minúscula; con mayúscula si empieza la frase | el horno, el mesón, el muro F |
| `{cosa}, {cual}` | {cosa} sin artículo y con mayúscula; {cual} con artículo | Mesón · el mesón |
| `{muro}` | siempre el más largo de la pieza | el muro F |
| `{largo}, {antes}, {anotado}, {largo_ref}` | metros, con coma y dos decimales | 5,02 |
| `{error}, {error_antes}` | centímetros, entero, redondeado hacia arriba y nunca 0 | 3 |
| `{n}, {van}, {cuantas}` | entero | 64 |
| `{lado}` | según hacia dónde mira la persona | a la derecha, a la izquierda, detrás de ti |
| `{falta}` | una de `captura.vuelta`, `captura.piso` o `captura.esquinas`, en ese orden | Te falta la vuelta a la derecha. |
| `{minimo}, {maximo}` | constantes de la app: 60 y 150 | 60 |
| `{equipo}` | con artículo indefinido, y con «del» o «de la» en la placa | un horno |

La primera letra de cada frase va en mayúscula, también después de un punto y aunque empiece con un hueco. Con 1, en singular: «1 foto».

**La voz** lee lo mismo que está escrito, con dos cambios: «m» y «cm» se dicen «metros» y «centímetros», y 5,02 se dice «cinco coma cero dos». Las que habla llevan 🔊.

## Permiso de la cámara

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `permiso.titulo` | El teléfono te va a pedir permiso para la cámara | antes de que pregunte el sistema, solo la primera vez |  |
| `permiso.texto` | Caminas por la cocina y las fotos se sacan solas. Quedan guardadas en este teléfono, sin tu ubicación. | siempre |  |
| `permiso.subida` | Para armar el 3D se suben a la cuenta del estudio. Antes te pregunto. | se agrega solo si subir fotos está encendido |  |
| `permiso.seguir` | Seguir | botón: abre la pregunta del sistema |  |
| `permiso.ahora_no` | Ahora no | botón: vuelve a la pieza |  |
| `negado.titulo` | La cámara está bloqueada | el permiso está negado |  |
| `negado.texto` | Sin ella no puedo sacar las fotos. Préndela en los Ajustes del teléfono y vuelve: sigues donde ibas. | el permiso está negado |  |
| `negado.ajustes` | Abrir los Ajustes del teléfono | botón |  |
| `negado.volver` | Volver a la pieza | botón |  |

## Sacar las fotos

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `captura.camina` | Camina despacio | título, mientras saca fotos |  |
| `captura.camina_como` | Junto a los muros, mirando el muro del frente. Las fotos salen solas. | al empezar | 🔊 |
| `captura.piso` | Baja un poco el teléfono: falta el piso {lado}. | los muros van bien y falta el piso | 🔊 |
| `captura.vuelta` | Te falta la vuelta {lado}. | falta un lado entero | 🔊 |
| `captura.esquinas` | Acércate a las esquinas, una por una. | la vuelta está completa y hay menos de {minimo} fotos | 🔊 |
| `captura.numero` | {n} fotos | en el centro de la vuelta; con una, «1 foto» |  |
| `captura.pausar` | Pausar | botón |  |
| `captura.terminar` | Terminar | botón, disponible siempre |  |
| `captura.completa` | Ya está la vuelta | título, cuando no falta nada | 🔊 |
| `captura.completa_que` | Tengo lo que necesito. Si quieres, repasa las esquinas. | debajo de ese título |  |
| `captura.ver` | Ver las fotos | botón amarillo, cuando no falta nada |  |
| `captura.pausa` | En pausa | título, al pausar |  |
| `captura.pausa_que` | {n} fotos guardadas en este teléfono. {falta} | debajo de ese título; {falta} es una de las tres frases de lo que falta |  |
| `captura.a_medias` | Quedaste en {n} fotos | título, al volver después de cerrar la app |  |
| `captura.a_medias_que` | Están todas. Párate cerca de donde sacaste esta, la última, y sigue. | debajo de ese título, con la última foto de fondo | 🔊 |
| `captura.seguir` | Seguir sacando | botón amarillo |  |
| `captura.salir` | Seguir otro día | botón: vuelve a la pieza y no borra nada |  |
| `captura.llena` | Llegué al máximo de {maximo} fotos. Con esto alcanza. | se detiene sola | 🔊 |

## Fotos que no se guardan

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `mala.movida` | Esa salió movida y no la guardé. Camina más lento. | movida | 🔊 |
| `mala.oscura` | Está muy oscuro para la foto. Prende una luz. | oscura; se queda mientras siga oscuro | 🔊 |
| `mala.quemada` | Hay demasiada luz de frente. Gira un poco. | quemada | 🔊 |
| `mala.igual` | Esa ya la tengo. Da un paso y sigue. | casi igual a la anterior | 🔊 |
| `mala.sin_espacio` | El teléfono no tiene espacio para más fotos. Libera un poco y sigue: las {n} que llevas están guardadas. | sin espacio; pasa sola a pausa | 🔊 |
| `mala.camara` | Otra app está usando la cámara. Ciérrala y toca Seguir sacando. | la cámara se cortó; pasa sola a pausa |  |

## Revisar las fotos

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `revisar.titulo` | {n} fotos | título |  |
| `revisar.texto` | Con esto se puede armar el 3D. Si en alguna sale una persona, tócala y bórrala. | no falta nada |  |
| `revisar.falta` | Puedo armar el 3D, pero puede salir incompleto. {falta} | falta algo |  |
| `revisar.pocas` | Son muy pocas para armar el 3D. Faltan unas {cuantas}. | hay menos de {minimo}; no aparece el botón de armar |  |
| `revisar.armar` | Subir las fotos y armar el 3D | botón amarillo |  |
| `revisar.a_donde` | Suben a la cuenta del estudio, sin tu ubicación. | sobre el botón |  |
| `revisar.mas` | Sacar más fotos | botón; en amarillo si faltan |  |
| `revisar.borrar` | Borrar esta foto | botón, con la foto abierta |  |
| `revisar.borrada` | Borré 1 foto. | cartel, junto a Deshacer |  |
| `apagada.texto` | Subir fotos está apagado. Las {n} quedan guardadas en este teléfono. El 3D se arma cuando se encienda. | subir fotos está apagado |  |
| `apagada.guardar` | Guardar y volver | botón amarillo, con la subida apagada |  |
| `apagada.ejemplo` | Ver el 3D de la cocina de ejemplo | botón, con la subida apagada |  |

## Mientras se arma

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `armando.titulo` | Armando el 3D… | título, con todas las fotos arriba |  |
| `armando.texto` | Las fotos ya subieron. Puedes salir: esto sigue solo. | debajo de ese título | 🔊 |
| `armando.anotar` | Anotar una medida | botón amarillo |  |
| `armando.anotar_por_que` | Mientras estés en la cocina, mide algo largo: un muro o un mesón. Con eso le doy el tamaño. | encima del botón | 🔊 |
| `armando.anotada` | Anotado: {referencia}, {largo} m. Cuando esté el 3D me muestras sus dos extremos. | ya anotó una; reemplaza a la frase anterior | 🔊 |
| `armando.salir` | Volver a la pieza | botón |  |
| `paso.subir` | Subir las fotos | paso 1 |  |
| `paso.forma` | Armar la forma | paso 2 |  |
| `paso.equipos` | Reconocer los equipos | paso 3 |  |
| `paso.va` | {van} de {n} | a la derecha del paso 1, mientras sube |  |
| `subiendo.titulo` | Subiendo las fotos… | título, mientras suben |  |
| `subiendo.texto` | Deja Levanta abierta hasta que terminen. | debajo de ese título |  |
| `senal.titulo` | Las fotos esperan señal | título, sin señal | 🔊 |
| `senal.texto` | Subieron {van} de {n}. Las demás están guardadas en este teléfono. Abre Levanta con señal y sigue desde ahí. | debajo de ese título |  |
| `senal.probar` | Probar de nuevo | botón |  |
| `fallo.forma` | No pude armar la forma: a las fotos les falta juntarse entre sí. Da otra vuelta, más lento. Las que tienes sirven. | no se pudo reconstruir | 🔊 |
| `fallo.sesion` | Tu cuenta se cerró. Entra de nuevo: las fotos siguen en este teléfono. | se venció la sesión al subir |  |

## El tamaño

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `tamano.pregunta` | ¿Qué datos tienes para referenciarme? | título, el 3D está listo y no hay referencia | 🔊 |
| `tamano.pregunta_que` | Ya tengo la forma, pero no el tamaño. Dame una medida que conozcas. Mientras más larga, mejor. | debajo de ese título | 🔊 |
| `tamano.tengo` | Tengo una medida | botón amarillo, si no hay referencia |  |
| `tamano.no_tengo` | No tengo ninguna | botón |  |
| `tamano.uso` | Estoy usando {referencia} como referencia. Con eso, {muro} mide unos {largo} m, con un error de unos {error} cm. | hay una referencia | 🔊 |
| `tamano.uso_varias` | Estoy usando {referencia} y {otra}. Con eso, {muro} mide unos {largo} m, con un error de unos {error} cm. | hay dos o más; con más de dos, {otra} es «{n} medidas más» | 🔊 |
| `tamano.mejor` | Tengo una medida mejor | botón amarillo; corta la voz de inmediato |  |
| `tamano.seguir` | Seguir con este tamaño | botón: va al mapa |  |
| `sello.sin` | Sin tamaño todavía | sello, no hay referencia |  |
| `sello.uso` | Referencia: {referencia}, {largo_ref} m | sello, hay referencia |  |
| `sello.provisional` | Tamaño provisional | sello, siempre que la escala sea provisional |  |
| `provisional.voz` | Esto es provisional. Supuse que la puerta mide {largo_ref} m, como una común. {muro} daría {largo} m, pero puede fallar en {error} cm. | se usa un tamaño típico | 🔊 |
| `provisional.seguir` | Seguir con lo provisional | botón: va al mapa, que mantiene el sello |  |
| `cambio.voz` | Listo, ahora uso {referencia}. {muro} pasó de {antes} a {largo} m, y el error bajó de {error_antes} a {error} cm. | un dato nuevo mejoró el tamaño | 🔊 |
| `cambio.igual` | Tu medida calza: {muro} sigue en {largo} m, y el error bajó de {error_antes} a {error} cm. | el cambio es de menos de 1 cm | 🔊 |
| `cambio.antes` | Antes | columna |  |
| `cambio.ahora` | Ahora | columna |  |
| `cambio.error` | Error | renglón |  |
| `cambio.seguir` | Seguir | botón amarillo: va al mapa |  |
| `cambio.deshacer` | Deshacer | botón: vuelve al tamaño de antes |  |
| `cambio.otra` | Tengo otra medida | botón |  |
| `choque.titulo` | Dos medidas no calzan | título | 🔊 |
| `choque.texto` | {referencia} mide {largo_ref} m, y con eso {muro} daría {largo}. Pero anotaste {anotado}. ¿Cuál mides de nuevo? | debajo de ese título | 🔊 |
| `choque.medir` | Medir de nuevo {cual} | dos botones; en amarillo, la que más conviene revisar |  |
| `choque.despues` | Verlo después | botón: queda el tamaño de antes, con un aviso en el mapa |  |
| `choque.pendiente` | Hay dos medidas que no calzan. Sigo con el tamaño de antes. | cartel, después de Verlo después |  |
| `hoja.titulo` | Pon una hoja carta en el piso | título, la persona no tiene ninguna medida | 🔊 |
| `hoja.texto` | Junto a un muro, bien estirada. Sácale unas fotos y con ella calculo el tamaño. Una medida más larga sirve más. | debajo de ese título | 🔊 |
| `hoja.camara` | Sacarle fotos a la hoja | botón amarillo: vuelve a la cámara |  |
| `hoja.puerta` | Usar una puerta común por ahora | botón: tamaño provisional. Solo si el 3D tiene una puerta |  |
| `hoja.horno` | Veo {equipo}, pero no sé cuánto mide. Dime una medida que conozcas. | reemplaza a la pregunta si reconoció un equipo sin ficha | 🔊 |
| `hoja.placa` | Muéstrame la placa de {equipo}. | solo cuando exista quien la lea; hasta entonces no aparece | 🔊 |

## Tengo una medida mejor

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `que.titulo` | ¿Qué mediste? | título de la hoja |  |
| `que.texto` | Mientras más largo, mejor. | debajo de ese título |  |
| `que.muro` | Otro muro | opción |  |
| `que.vano` | Una puerta o una ventana | opción |  |
| `que.hoja` | Una hoja carta en el piso | opción; ya trae 27,9 cm y no pide escribir |  |
| `que.otra` | Otra cosa | opción |  |
| `que.sin_nombre` | Un mueble de ≈ {largo} m | opción, si todavía no se sabe qué es |  |
| `que.aprox` | ≈ {largo} | a la derecha de cada cosa; sin tamaño no aparece |  |
| `tocar.primero` | Toca un extremo | título, no hay ninguno marcado | 🔊 |
| `tocar.segundo` | Toca el otro extremo | título, falta uno | 🔊 |
| `tocar.texto` | Justo donde pusiste la huincha o el láser. Con dos dedos lo giras. | debajo de los dos títulos |  |
| `tocar.largo` | Usar todo el largo | botón: marca los dos extremos solo |  |
| `tocar.deshacer` | Mover el primero | botón, con uno marcado |  |
| `tocar.otra` | Elegir otra cosa | botón |  |
| `tocar.cerca` | Los dos extremos están casi juntos. Toca el otro más lejos. | error | 🔊 |
| `tocar.nada` | Ahí no hay nada. Toca un borde del dibujo. | error |  |
| `escribir.titulo` | {cosa}, de punta a punta | título |  |
| `escribir.texto` | En el 3D, ≈ {largo} | debajo de ese título, si ya hay tamaño |  |
| `escribir.sin` | ¿Cuánto mide? | debajo de ese título, si no hay tamaño |  |
| `escribir.laser` | Láser | pestaña |  |
| `escribir.huincha` | Huincha | pestaña |  |
| `escribir.sabia` | Ya la sabía | pestaña, la elegida la primera vez |  |
| `escribir.listo` | Listo | tecla amarilla |  |
| `escribir.leido` | = {largo} m | si escribió sin coma, en el segundo renglón |  |
| `escribir.rango` | Va entre 0,05 y 60 m | error, con el número en coral |  |
| `escribir.vacio` | Escribe la medida | tocó Listo sin escribir |  |
| `escribir.raro` | ¿{largo} m? En el 3D salía cerca de {antes}. | difiere más de 30 % de lo que salía: pregunta antes de usarla |  |
| `escribir.raro_si` | Está bien, mide {largo} | botón |  |
| `escribir.corregir` | Corregir | botón amarillo |  |

## La voz y el modo de prueba

| Clave | Frase | Cuándo | Voz |
|---|---|---|---|
| `voz.apagar` | Apagar la voz | nombre del botón de sonido, para lector de pantalla |  |
| `voz.prender` | Prender la voz | el mismo botón, con la voz apagada |  |
| `ejemplo.entrar` | Probar sin cuenta | botón de texto que se agrega en Entrar |  |
| `ejemplo.inicio` | Probar con la cocina de ejemplo | botón de texto que se agrega en Inicio |  |
| `ejemplo.sello` | Ejemplo | en la cabeza, en todas las pantallas del modo de prueba |  |

## Lo que lee el lector de pantalla

| Dibujo | Qué dice |
|---|---|
| La vuelta | {n} fotos. Muros: {m} de 12 lados. Piso: {p} de 12 lados. {falta} |
| El 3D, sin tamaño | La cocina en tres dimensiones: {muros} muros, {vanos} entre puertas y ventanas, {equipos} equipos. Sin tamaño todavía |
| El 3D, con tamaño | Lo mismo, y después cada muro por separado: «Muro F, aproximado, 5,02 metros» |
| Los dos extremos | Extremo 1, marcado. Extremo 2, sin marcar. «Usar todo el largo» los marca sin tocar el dibujo |
| Una foto | Foto {i} de {n} |
