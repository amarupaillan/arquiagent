# Diseñador de componentes

Encargo 12, parte D. Escrito el 2026-12-24 leyendo el código de `main` (e38a0a3). **Los pasos 1 y 2 están construidos** (ver abajo); los pasos 3 a 5, no. Nada se ha probado en un iPad.

## Lo que ya existe

| Qué | Dónde |
|---|---|
| Pieza como árbol de partes (pieza → grupo → parte), hasta 120, con material, medidas, corrimiento, superficie (lisa, rejilla, ganchos…) | `packages/ops-schema/src/component.ts` |
| Partes agregadas: caja o tubo, ubicadas respecto de los bordes, repetidas, o que descuentan material | `PartShape`, `packages/scene-core/src/component/` |
| Orden única para cambiar una pieza, por botón o por frase (propuesta → Está bien / Deshacer) | `set_component`, `plan-core/src/resolve/component.ts` |
| La IA entiende "de rejilla", "cuatro repisas", "dos ganchos al costado" | `apps/web/lib/understand/component*.ts` |
| Ficha con el árbol de partes en Propiedades | `apps/web/components/plan/component-sheet.tsx` |
| Bloqueo de productos (`catalog_id`), comprobado también en el resultado | `isLocked`, `alteredProduct` |
| El visor dice qué parte se tocó (lápiz y dedos ya distinguidos) | `scene-view` (`Hit.part`, `fingers.ts`) |
| Guardar un componente propio al aceptar (`own`, `ai`) | `apps/web/lib/library/own.ts` |

## Qué falta

1. **Una pantalla solo para la pieza.** Hoy se edita dentro de la cocina entera; en una estantería no se puede apuntar bien a una parte.
2. **Partir de cero.** Siempre hay un generador detrás del nombre. Lo desconocido es una caja `body`, que se puede esconder a mano, pero no hay "pieza en blanco".
3. **Manos.** No se arrastra, estira, copia ni une una parte: solo casillas y frases.
4. **Unir.** Las partes se ubican respecto de los bordes de la pieza, no unas de otras. No hay imán entre partes.
5. **Espesores.** Cubierta, repisa y pilar los calcula el generador; solo se cambian estirando la parte entera.
6. **Guardar de verdad.** La migración `20261222170000_library_tags.sql` no está aplicada: hoy el componente propio **no se guarda**. Tampoco se le puede poner nombre ni reabrirlo desde la librería.
7. **Sin medir:** la IA real en los cambios de partes, y el iPad.

No alcanza hoy, y queda fuera: piezas inclinadas o curvas, girar una parte, perfiles doblados, planos de taller (despiece).

## Cómo sería

- Se abre desde la ficha de una pieza propia ("Editar pieza") o desde la librería ("Componente nuevo").
- Muestra la pieza sola, con vistas **3D, frente, lado y arriba**. Se edita en las vistas planas, que es donde el lápiz es exacto; en 3D se mira y se elige.
- A la derecha, la lista de partes y sus medidas en mm, que se pueden escribir.
- Abajo, el cuadro de texto y voz. La IA responde con `set_component`; la propuesta se ve y se acepta.
- Arrastrar, estirar y copiar producen **la misma orden**. No hay un segundo camino ni un segundo modelo de datos.
- Original de marca (`catalog_id`): el botón no aparece; se ofrece "Hacer una copia propia". El diseñador comprueba `isLocked` al abrir y el servidor ya lo rechaza.
- Límite conocido: un equipo **leído de un plano** con nombre de marca no lleva `catalog_id` y por eso es editable. Marcar la librería es de Catálogo (parte C).

## Plan

Cada paso se entrega y se prueba solo, en el iPad, con lápiz.

| Paso | Qué se construye | Prueba de término (iPad) |
|---|---|---|
| **1. Ver la pieza sola** | Pantalla con las cuatro vistas, elegir parte con el lápiz, cambiar medidas y material en casillas, hablar. Reusa visor, ficha y `set_component`. Sin cambios de esquema. | Abrir una estantería, tocar la segunda repisa en el frente, subirla 100 mm y pedir "de rejilla". |
| **2. Manos** | Mover, estirar (manillas), copiar y borrar partes, con imán a bordes de otras partes (5 mm de grilla). Un arrastre = un Deshacer. | Copiar una repisa, dejarla a ras de un pilar y estirar la pieza 200 mm: todo sigue en su lugar. |
| **3. Pieza en blanco y agregar** | Primero `ops-schema`: marca de pieza sin generador. Botones tablero, caja, tubo y pata; repetir con separación exacta. | Armar desde cero una estantería de 4 patas y 3 tableros, con dos separadores, solo con lápiz. |
| **4. Guardar y reusar** | Nombre, "Guardar como componente", "Mis componentes" y reabrir (guarda variante). Necesita la migración aplicada en el Mac. | Guardar, ponerla en otro plano y cambiarla sin tocar la primera. |
| **5. Describirla entera** | Desde una frase ("estantería de 1,20 con 3 niveles y ganchos al costado") la IA propone la pieza completa y pregunta lo que falta, con la guía `componentes`. Frases de `knowledge/componentes/casos.md`, medidas en el Mac. | 8 de 10 frases salen a la primera. |

## Decisiones que propongo

- Mismo árbol de partes; no se escribe un modelador libre de mallas. Sin Blender dentro de la app.
- "Unir" es imán más posición respecto de los bordes. Un anclaje parte-a-parte solo si el paso 2 muestra que no basta.
- Muestra cm con un decimal, como la ficha y el resto de la app: es la medida exacta al milímetro y no mezcla dos unidades en la pantalla.

## Carpetas y choques

Nuevo: `apps/web/components/designer/**`. Toca `scene-view` (vistas planas y manillas), `plan-core/src/resolve/component.ts` y, en el paso 3, `ops-schema`. Antes del paso 1 conviene que estén unidas las ramas de Instalaciones que tocan las mismas carpetas.

## Paso 1: cómo quedó

Plano o maqueta → tocar un equipo propio → Propiedades → **Editar pieza**. La pieza ocupa el lugar del plano; el panel, el chat, "Está bien" y "Deshacer" son los de siempre.

- Vistas planas dibujadas como SVG (`pieceView` de `scene-core/src/views.ts`); el 3D es el visor de la maqueta, sin piso.
- Al tocar una parte salen sus casillas y queda citada en el chat: lo que diga va con su nombre delante.
- No hace falta cambiar el esquema.

Probado en Chrome sin pantalla, con la demostración: abrir un mesón, tocar la repisa, subirla a 35 cm, verla en azul, "Está bien", y la vista 3D. **Sin probar:** iPad, lápiz real, voz, IA real, una estantería y una pieza girada en la maqueta.

## Paso 2: cómo quedó

- En Frente, Costado y Arriba, una parte se arrastra tomándola y se estira con los puntos azules. Se pega a los bordes de las otras partes; si no, avanza de 5 en 5 mm. Un segundo dedo la suelta donde estaba.
- Las manillas salen solo en los lados largos (más de 48 px en pantalla): el espesor de una repisa se cambia en sus casillas o hablando.
- "Copiar parte" deja otra al lado; "Quitar parte" la saca.
- Todo es `set_component` (`scene-core/src/component/edit.ts`). La copia es una parte agregada, así que sigue a ras de su borde cuando la pieza cambia de tamaño.
- "Deshacer" saca un gesto a la vez: cada arrastre, copia o casilla del diseñador es un cambio aparte y da por bueno el anterior.

Probado en Chrome sin pantalla, con ratón: arrastrar una repisa, copiarla, quitar la copia y deshacer. Que la copia siga a ras al agrandar la pieza está en las pruebas. **Sin probar:** iPad, lápiz, dedos y estirar en pantalla.

## Paso 3: cómo quedó

- "Empezar en blanco" deja la pieza sin lo que dibuja el generador (`build.blank`). Conserva su nombre, medidas y lugar; "Deshacer" la devuelve.
- "Tablero", "Caja", "Tubo" y "Pata" agregan una parte que después se mueve y se estira con la mano. Las patas van cayendo en las cuatro esquinas.
- En una parte agregada, "Repetir" pone varias iguales con el espacio libre exacto entre una y otra (`repeat.gap`).
- No crea piezas nuevas en el plano: se parte de un equipo ya puesto (diciéndolo o desde "Equipos").

Probado en Chrome sin pantalla: en blanco, cuatro patas, un tablero, repetirlo y deshacer. **Sin probar:** iPad, lápiz, IA real.
