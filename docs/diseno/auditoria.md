# Auditoría: la app vista por alguien que no entiende nada

Fecha: 2026-12-23. Base: `main` (`16c03b5`), `integracion-nocturna` (`d2783c5`, todavía a medio unir) y seis ramas con pantallas nuevas.

## Resumen

**La app dibuja bien, pero le pide a la persona saber demasiado.** Los botones tienen buen tamaño y casi todo se puede deshacer. Lo que falla es otra cosa: cambia el plano sin decirlo, no entiende un toque natural, y muestra todas sus herramientas a la vez con nombres de taller. Cada rama nueva suma un botón más.

## Segunda pasada: la app integrada

El mismo día se repitieron los problemas graves en `claude/nifty-sagan-v4eh6o` (`a69a8d0`), que ya une la primera tanda.

| N.º | Resultado |
|---|---|
| 1, 2, 10 | **Siguen igual.** Tocar PDF aceptó la propuesta y el chat siguió preguntando. Tocar el arco de la puerta abrió la cocina. Todavía ofrece correr la puerta hacia arriba |
| 3, 5 | **Peor.** La cabecera ya tiene Cotizar, Láminas, PDF y DXF |
| 7 | **Peor.** En el teléfono los botones nuevos usan otra fila y el plano quedó más chico |
| 13 | **Peor, y sube a gravedad 3.** La ficha tiene dos listas, "Materiales" y "Partes", con las mismas partes. Mover y Borrar quedan al final. Un material se elige entre más de 40, incluido el vidrio para una taza de lavaplatos |
| 6 | Sigue igual: 8 secciones |

El 13 sube porque Amaru definió que elegir una pieza y ver sus partes es el centro de la app.

![Fichas del muro, el lavaplatos y la puerta](capturas/12-panel-integrado.jpg)

Teléfono: [captura](capturas/13-telefono-integrado.jpg). El 4 y los de gravedad 2 y 1 no se repitieron, salvo el 10.

## Cómo se hizo

Se usó la app en modo demostración, con la IA de mentira, en Chromium con tamaño de iPad Pro 11 (acostado y parado) y de iPhone 13. La persona imaginaria solo conoce las palabras que ve en la pantalla, toca lo que parece obvio y no lee párrafos.

**No se probó:** un iPad de verdad, el Apple Pencil, el micrófono, la IA real, una cuenta nueva sin planos, ni una persona real. El papá de Amaru sigue siendo la prueba que vale.

Gravedad: **4** puede arruinar el trabajo, **3** la persona se queda pegada, **2** la hace dudar o demorarse, **1** detalle.

## Los problemas, por impacto

| N.º | Qué pasa | Dónde | Gravedad |
|---|---|---|---|
| 1 | **Tocar PDF o DXF acepta la propuesta sin avisar.** El mesón azul pasó a negro, ya aceptado, con solo abrir el PDF. El asistente sigue preguntando "¿Lo dejo ahí?". Entregas hace lo contrario: ahí la propuesta no va en los archivos | Mesa y Entregas | 4 |
| 2 | **Tocar el dibujo de la puerta elige toda la cocina.** Solo responde el hueco en el muro. La hoja y el arco, que es lo que uno toca, abren "Alto del cielo". Lo que diga después queda apuntado a la pieza equivocada | Mesa | 3 |
| 3 | **Todo está a la vista a la vez.** En `integracion-nocturna` la mesa muestra 3 vistas, 3 archivos, 3 pestañas, 6 botones abajo, revisión, zoom y chat, y faltan por unir "Cotizar" y la barra izquierda. Nada dice cuál es el paso siguiente | Mesa | 3 |
| 4 | **La misma cosa tiene muchos nombres.** Una foto es Render, Renders, Renderizar, Foto, Foto rápida, Render realista. Los equipos son Equipos, Librería y "piezas genéricas" | Toda la app | 3 |
| 5 | **Terminar no tiene un lugar.** Los archivos están en PDF, DXF, Láminas (cuatro botones más), Entregas, Cotizar y Comparar versiones | Mesa, Entregas | 3 |
| 6 | **El menú tiene 8 secciones más los planos recientes.** Tres son para algo que pasa dentro de un plano (Renders, Entregas) o casi nunca (Papelera). "Levantamientos" no se explica solo | Menú | 3 |
| 7 | **En el teléfono las medidas se tapan entre ellas.** En la cocina en L no se leen, y el plano ocupa cerca de un tercio de la pantalla | Mesa, teléfono | 3 |
| 8 | **Palabras de oficio sin explicar:** DXF, vano, cenefa, elevaciones, cortes, 24 mm, "Cielo", "Borrador", "Versión 2" | Toda la app | 2 |
| 9 | **"Preciso" no dice qué hace.** Nombra cómo está, no lo que pasará al tocarlo, y la explicación solo sale con mouse | Mesa | 2 |
| 10 | **Pregunta con respuestas imposibles.** "Corre la puerta 50 cm" ofrece arriba y abajo en un muro horizontal. Al elegir una, explica que no se puede y pregunta de nuevo | Mesa | 2 |
| 11 | **"Está bien" aparece apagado cuando no hay nada que aprobar.** Parece que falta hacer algo | Mesa | 2 |
| 12 | **Hay dos formas de responder una misma propuesta:** Sí / No, sáquelo en el chat, y No era eso / Está bien abajo | Mesa | 2 |
| 13 | **El panel de una pieza es un formulario.** Un lavaplatos abre 7 números antes de Mover, Cambiar y Borrar, que quedan cortados abajo. En la app integrada empeoró: ver la segunda pasada | Propiedades | 3 |
| 14 | **Fotos pide elegir lente.** "24 mm, 28 mm, 35 mm" no significa nada para quien no saca fotos. Tampoco cuál conviene entre Foto rápida y Render realista | Render | 2 |
| 15 | **Renders vacío da instrucciones en vez de llevar.** "Abra un plano, pase a Render y toque Foto" son tres pasos de memoria | Renders | 2 |
| 16 | **La cotización parte en "$0" con letra grande.** Dice que faltan precios, pero el total falso manda | `lista-equipos-cotizacion` | 2 |
| 17 | **Láminas nombra los muros de la A a la I.** Para saber cuál es cada uno hay que mirar un dibujo mínimo en la esquina | Láminas | 2 |
| 18 | **Comparar parte contra la hoja en blanco** si hay dos versiones: 19 cambios que no dicen nada | Comparar | 2 |
| 19 | **Los números de aviso tapan el nombre del equipo** en el plano | `integracion-nocturna` | 2 |
| 20 | **El aviso de "Hablar" queda encima de otro aviso**, y los dos se leen mal | Mesa | 1 |
| 21 | **Inicio repite.** Los mismos tres planos salen en Planos en curso, Lo último que pidió y Planos recientes | Inicio | 1 |
| 22 | **"Nuevo plano" no enciende nada propio en el menú** y muestra tres pasos numerados, aunque solo se exige uno | Nuevo plano | 1 |
| 23 | **Los planos sin nombre se llaman "Croquis del 23 dic, 13:56"** y en la lista angosta quedan cortados | Listas | 1 |
| 24 | **Letra de 11 y 12 px** en la mesa y el menú, para un usuario principal que es el papá | Toda la app | 2 |
| 25 | **"Se ve muy IA"** (Amaru). Fondos de colores con grano, vidrio y tarjetas flotando compiten con el plano | Toda la app | 2 |

El N.º 3 se empeora solo: cada rama trae su propio botón.

## Las pruebas de los más graves

**1. Abrir el PDF acepta la propuesta.** Izquierda, antes. Derecha, después de tocar PDF. Es a propósito (D53: "exportar da por buena la propuesta que está en pantalla"), pero la pantalla no lo dice. Esa parte de D53 cambió el 2026-12-23: la app va a preguntar.

![Antes y después de tocar PDF](capturas/01-pdf-acepta-solo.jpg)

**2. Se tocó la hoja de la puerta y quedó elegida la cocina.**

![Panel de la cocina abierto al tocar la puerta](capturas/02-tocar-la-puerta.jpg)

**3 y 14. La mesa con parte de las ramas unidas.**

![Mesa en Plano y en Render](capturas/03-mesa-integrada.jpg)

**6 y 21. Inicio y menú.**

![Inicio](capturas/04-inicio.jpg)

**7. Teléfono.**

![Medidas encimadas en el teléfono](capturas/06-telefono-tapado.jpg)

**10. Primero ofrece arriba y abajo; después dice que no se puede.**

![Pregunta con direcciones imposibles](capturas/05-direccion-imposible.jpg)

**13. El panel de un lavaplatos: `main` y `maqueta-edicion-libre`.**

![Panel de la pieza](capturas/07-panel-pieza.jpg)

Otras: [láminas](capturas/08-laminas.jpg), [cotización](capturas/09-cotizacion-cero.jpg), [aviso encima de otro](capturas/10-aviso-encima.jpg), [comparar](capturas/11-comparar.jpg).

## Lo que ya está bien y no se toca

- Azul es propuesta, negro es aceptado, rojo se borra. Siempre viene con una frase.
- Preguntar con botones cuando hay dudas.
- Deshacer sin límite, y una papelera que no borra nada y lo dice.
- Los errores del micrófono dicen qué pasó y qué hacer.
- "Toque una pieza para cambiarla, o diga qué quiere" es la mejor frase de la app.
- Casi todos los botones miden 44 px o más, y ninguna pantalla revisada se corre hacia el lado.
