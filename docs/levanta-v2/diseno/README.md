# Levanta v2, parte D: captura y conversación de escala

2026-12-22. Diseño de las pantallas nuevas, sobre la lámina azul ya aprobada (D-1). Falta que el dueño las recorra en su teléfono.

**Para quién.** Una persona de pie en una cocina, con una mano, a veces con mala luz o apurada, que no es técnica. Por eso todo lo que se toca está abajo, mientras camina no toca nada, y lo que dice la voz también está escrito.

| Archivo | Qué tiene |
|---|---|
| [textos.md](textos.md) | todas las frases, con su clave y sus huecos |
| [componentes.md](componentes.md) | solo lo nuevo o cambiado |
| [tokens.json](tokens.json) | copia exacta del aprobado |
| `pantallas/` | 23 imágenes de 390 × 844 puntos, al doble |
| `fuente/` | el programa que las dibuja; el HTML queda en `fuente/html/` |

## El recorrido

```
Pieza nueva → 01 Permiso → 02 Capturar ⇄ Pausa → 03 Revisar → 04 Armando
                                                                   ↓
Mapa (ya aprobado) ← 05 El tamaño ⇄ 06 Una medida mejor ← ← ← 05 El tamaño
```

Son seis pantallas. Lo demás son estados de la misma.

### 01 Permiso

| Estado | Cuándo | Se toca y lleva a |
|---|---|---|
| `01-permiso` | la primera vez, antes de la pregunta del sistema | **Seguir**: pregunta del sistema, y si acepta, 02. **Ahora no**: la pieza |
| `01-permiso-negado` | el permiso está negado, también si lo quitan después | **Abrir los Ajustes**. Al volver con permiso, sigue solo en 02 |

La frase sobre subir las fotos solo aparece con la subida encendida. Reemplaza al texto del permiso anterior, que prometía que la imagen «no se guarda ni se manda»: ya no es cierto.

### 02 Capturar

Al entrar empieza sola. Cada foto buena prende un borde blanco 120 ms, vibra corto y suma uno.

| Estado | Cuándo | Se toca y lleva a |
|---|---|---|
| `02-capturar` | sacando fotos | **Pausar**, **Terminar** (03) |
| `02-capturar-foto-mala`, `02-capturar-oscura` | la última foto se descartó | lo mismo; el cartel se va solo |
| `02-capturar-pausa` | tocó Pausar, entró una llamada, salió de la app o se llenó el teléfono | **Seguir sacando**, **Seguir otro día** (la pieza), **Ver las fotos** (03) |
| `02-capturar-a-medias` | abre una pieza con fotos sin terminar | igual que en pausa. De fondo va la última foto, para saber dónde pararse |
| `02-capturar-completa` | la vuelta está llena y hay 60 fotos o más | **Ver las fotos** (03). Sigue sacando mientras no toque nada |
| `02-capturar-letra-grande` | letra del sistema al máximo | la vuelta se cambia por el número y la frase; Pausar queda fijo |

**Qué falta** sale en este orden, una sola frase a la vez:
1. Un lado sin fotos de muro: `captura.vuelta`.
2. Un lado sin fotos del piso: `captura.piso`.
3. Todo cubierto, pero menos de 60 fotos: `captura.esquinas`.
4. Nada: `02-capturar-completa`.

La app no sabe cuántas esquinas tiene la pieza hasta que se arma el 3D. Sabe hacia dónde apuntó cada foto: por eso dice qué lado falta y no «te faltan 2 esquinas».

**Aviso de foto mala.** Si fallan varias cosas se dice una: oscura, quemada, movida, igual. El cartel dura 3 segundos, o lo que dure el problema si es la luz. La voz no repite la misma frase antes de 8 segundos. «Esa ya la tengo» solo aparece tras 3 seguidas: quedarse quieto un momento no es un error.

### 03 Revisar las fotos

| Estado | Cuándo | Se toca y lleva a |
|---|---|---|
| `03-revisar` | la subida está encendida | **Subir las fotos y armar el 3D** (04). Tocar una foto la abre grande, con **Borrar esta foto** y después Deshacer |
| `03-revisar-subida-apagada` | la subida está apagada (así viene) | **Guardar y volver** (la pieza). **Ver el 3D de la cocina de ejemplo** (05, modo de prueba) |

Si falta algo, el texto lo dice y **Sacar más fotos** pasa a ser el amarillo; armar queda con borde. Con menos de 60, armar no aparece.

Nada sube antes de tocar ese botón. Con la subida apagada no hay ningún botón que la encienda.

### 04 Armando

| Estado | Cuándo | Se toca y lleva a |
|---|---|---|
| `04-armando` | las fotos ya están arriba | **Anotar una medida** (06, sin tocar extremos). **Volver a la pieza** |
| `04-armando-sin-senal` | se cortó mientras subía | además **Probar de nuevo**. Al volver la señal con la app abierta, sigue sola desde la que faltaba |

Mientras sube es la misma pantalla con `subiendo.titulo` y «38 de 64» en el primer paso. «Puedes salir» se dice solo cuando la última foto está arriba. No se promete cuánto demora.

**Anotar una medida acá es a propósito:** el 3D puede terminar cuando la persona ya se fue, y la medida hay que tomarla en la cocina. Elige qué midió y escribe. Cuando el 3D está listo, la app abre directo en «Toca un extremo» con ese dato.

Al terminar, 05 se abre sola si la app está en esta pantalla.

### 05 El tamaño

Una sola pantalla: el 3D, el sello que dice cómo está el tamaño, lo que dice la app y un botón amarillo. El estado lo decide el motor de escala, no la app:

| Estado | Lo que hay | Se toca y lleva a |
|---|---|---|
| `05-tamano-sin` | ninguna referencia. No se muestra ningún número | **Tengo una medida** (06). **No tengo ninguna** (`-hoja-carta`) |
| `05-tamano-en-uso` | una o más reales, sin conflicto | **Tengo una medida mejor** (06). **Seguir con este tamaño** (Mapa) |
| `05-tamano-provisional` | solo un tamaño típico | **Tengo una medida** (06). **Seguir con lo provisional** (Mapa, con el sello puesto) |
| `05-tamano-cambio` | acaba de entrar un dato que calza | **Seguir** (Mapa), **Deshacer**, **Tengo otra medida** (06) |
| `05-tamano-no-calza` | dos reales en conflicto | medir de nuevo una u otra (06, ya elegida). **Verlo después**: queda el tamaño de antes |
| `05-tamano-hoja-carta` | dijo que no tiene ninguna | **Sacarle fotos a la hoja** (02). **Usar una puerta común por ahora** (`-provisional`), solo si hay una puerta |
| `05-tamano-letra-grande` | letra del sistema al máximo | igual que provisional; se desplaza y el amarillo queda fijo |

- Un tamaño típico nunca se usa sin que la persona lo pida.
- En el conflicto, el amarillo es la medida que el motor recomienda revisar. Si no hay un tamaño de antes, el 3D queda sin tamaño.
- Cambiar el tamaño no recarga nada: los números cambian en 250 ms, y sin animación con «Reducir movimiento».
- Las fotos de la hoja se suman a las que había; hay que armar el 3D otra vez, y pasa por 03.

### 06 Una medida mejor

Tres pasos, y el tercero vuelve a 05:

| Paso | Qué se ve | Qué se toca |
|---|---|---|
| `06-medida-que` | lo que conviene medir, en el orden que da el motor | una fila. «Otro muro», «Una puerta o una ventana» y «Otra cosa» piden tocarla en el 3D |
| `06-medida-tocar` | la cosa elegida, sola y grande | los dos extremos. **Usar todo el largo** los marca solo: así alcanza una mano |
| `06-medida-escribir` | el número sobre el dibujo | con qué se midió, el número y **Listo** |

- La hoja carta solo se ofrece si ya le sacaron fotos. Trae 27,9 cm y se salta el paso de escribir.
- El dedo tapa el punto, por eso aparece una lupa encima. Al soltar, el punto se pega a la esquina o al borde más cercano (hasta 24 puntos). Con el segundo, pasa sola a escribir.
- «Láser», «Huincha» o «Ya la sabía» cambian cuánto error se le supone al dato. Queda elegida la última usada.
- Un muro entero medido con láser o huincha pasa de lápiz a tinta en el Mapa. Lo demás sigue con ≈.
- El teclado se lee igual que en el diseño aprobado: `2,4` son metros, `240` centímetros, `2400` milímetros. Al pegar texto acepta además «2.40 m» y «240 cm».

## La voz

- Habla al cambiar de estado, nunca encima de sí misma, y dice lo mismo que está escrito.
- **Cualquier toque la corta.** Tocar «Tengo una medida mejor» a mitad de frase la calla en ese instante.
- El botón redondo la apaga, y la app lo recuerda. Apagada, el texto sigue ahí.
- Con VoiceOver o TalkBack prendido la voz de la app no habla: la frase la lee el lector.

## Criterios

| Criterio | Dónde se cumple |
|---|---|
| AC-D1 modo de prueba | «Probar sin cuenta» en Entrar y «Probar con la cocina de ejemplo» en Inicio, como botones de texto (sin dibujo propio). Recorre 02 a 06 con «Ejemplo» en la cabeza |
| AC-D2 fotos solas | `02-capturar`, `-pausa`, `-completa` |
| AC-D3 fotos malas | `02-capturar-foto-mala`, `-oscura`; las cuatro frases, en [textos.md](textos.md) |
| AC-D4 nada se pierde | `02-capturar-a-medias`, `04-armando-sin-senal` |
| AC-D5 subida apagada | `03-revisar-subida-apagada`; encendida, `03-revisar` |
| AC-D6 escala | 05 y 06 |
| AC-D7 contradicción | `05-tamano-no-calza` |
| AC-D8 frases fijas, provisional siempre dicho | [textos.md](textos.md); el sello en 05 y en el Mapa |
| AC-D9 casos límite | `01-permiso-negado`, `04-armando-sin-senal`, las dos de letra grande; sin espacio es la pausa con `mala.sin_espacio` |
| AC-D10 claves | no se ve; con la sesión vencida, `fallo.sesion` |

## Para quien programa

- **La vuelta después de cerrar la app.** Si el teléfono no da un rumbo que sirva entre una sesión y otra, la vuelta parte vacía pero las fotos y su número se quedan. No se inventa cobertura.
- **Teléfono más chico (360 × 640).** La imagen de 02 y el 3D ceden alto; el texto y los botones no. Bajo 300 de imagen, se desplaza el texto.
- **Android.** El botón o gesto de atrás hace lo mismo que la flecha. En 02 pausa, no sale.
- La pantalla no se apaga sola en 02, 05 y 06.
- Los nombres de los equipos salen del reconocimiento. Sin nombre se usa `que.sin_nombre`.
- Los umbrales de esta hoja (12 lados, 60 y 150 fotos, 3 y 8 segundos, 24 puntos, 30 %) son un punto de partida, sin probar en una cocina real. Van como constantes.

## Decisiones mías, que se pueden cambiar

1. La hoja carta va después de «No tengo ninguna», no antes: deja unos 9 cm de error en 5 m.
2. Anotar una medida mientras se arma el 3D. No estaba en el encargo.
3. «Muéstrame la placa» tiene su frase, pero no aparece: nadie la lee todavía en esta parte.
4. El 3D va a lápiz, y la referencia, con borde blanco sin relleno. El blanco lleno sigue siendo solo lo verificado.

## Preguntas para el dueño

1. **¿Quién enciende la subida de fotos?** Supuse que tú, para todos, y que nadie más ve ese botón.
2. **¿La voz parte prendida?** Supuse que sí. En un local con clientes puede molestar.
3. **¿Se puede hacer un plano con tamaño provisional?** Supuse que sí, con el sello puesto y como borrador.

## Cómo se cambia

Se corrige en `fuente/`, nunca en las imágenes. Desde esa carpeta:

1. `python3 textos.py` rehace `textos.md` y `python3 pantallas.py`, el HTML.
2. `/Users/amaru/Desktop/AgentLine/levanta-prueba/.venv/bin/python ver.py` revisa cortes, textos montados, contraste, toques y enlaces, y saca las imágenes. Necesita internet para la letra Jost.

La cocina dibujada es la inventada de `packages/scan-contract`. No hay fotos ni personas reales.
