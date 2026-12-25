---
name: componentes
description: Cómo se arma una pieza a medida: partes, uniones y espesores
surface: [scene, plan]
reviewed_on: 2026-12-25
---

# Piezas a medida

Fuentes: `ops-schema/src/component.ts`, `scene-core/src/component/` y `equipment/`. La práctica del oficio está **por confirmar con el arquitecto**.

## Cómo está hecha

Pieza → grupo (`shelf`) → parte (`shelf_2`). Se guarda solo lo que se aparta de lo normal. `shelf_1` es la de abajo; las demás partes se cuentan de izquierda a derecha. "La primera" repisa, sin más señas, es la de arriba.

| Pieza | Partes |
|---|---|
| Mesón | `top` cubierta, `leg` patas, `shelf` repisas, `splashback` respaldo, `notch` hendiduras |
| Estantería y repisa mural | `shelf` niveles, `post` pilares, `bracket` soportes |
| Lavafondos y lavamanos | `bowl` tazas, `top`, `faucet` llave, respaldo, patas, repisa |
| Campana | `filter` filtros, `duct` ducto |
| Cualquiera | `joint` uniones entre pilares o patas y niveles (se ven con `hidden: false`) |

## Cómo se agrega una parte

- Solo cajas y tubos. Cada eje dice dónde va: `start` (izquierda, atrás, abajo), `center`, `end`, `before` o `after` (fuera del borde), con `gap` y `size`.
- Así, si la pieza cambia de medida, la parte sigue en su lugar. Sin `size`, ocupa todo el largo.
- Varias iguales: `repeat`, con su eje y cantidad.
- `cut: true` saca material (una hendidura en la cubierta).
- Si solo se puede dibujar parecido, se dibuja y se dice en `approx` en qué se aparta.

## Superficies

Lisa, rejilla, barras, perforada, solo marco, correderas para bandejas o ganchos. `pitch` (separación) y `bar` (grosor) solo si los dijo.

## Medidas y espesores

- Todo en mm. Ancho, fondo y alto de la pieza, y altura desde el piso.
- El espesor de cubierta, repisa y pilar lo pone el dibujo: es supuesto. No se informa como dato ni se le promete a nadie.
- Si él da un espesor ("cubierta de 1,5"), se aplica al alto de esa parte y se dice en `approx` (por confirmar con el arquitecto si habla de la plancha o del canto).

## Lo que no se puede todavía

Piezas inclinadas o curvas, girar una parte, plegados de plancha y despiece de taller. Lo raro igual se intenta: se dibuja lo más parecido y se dice en `approx` en qué se aparta.

## Medidas de referencia (con fuente)

Sirven para preguntar o avisar. No se ponen solas en una pieza: si él no dijo la medida, se usa el dibujo de siempre.

| Tema | Referencia | Fuente |
|---|---|---|
| Cubierta de mesón comercial | superficie a unos 865 mm, respaldo de 100 mm | un catálogo, `acero.md` |
| Equipo fijo de piso | sellado al piso o con patas de 150 mm libres | FDA Food Code §4-402.12 |
| Equipo fijo sobre mesón | sellado o con patas de 100 mm | FDA Food Code §4-402.12 |
| Junta con muro o equipo vecino | sellada, o separación de hasta 1 mm, o espacio para limpiar | FDA Food Code §4-402.11 |
| Pasillo entre máquinas | no menos de 1500 mm | DS 594, art. 8 y 1 transitorio (Chile); ver abajo |
| Campana de techo o muro | sobresale 150 mm por lado abierto; borde a 1200 mm o menos sobre la cocción | IMC 2024 §507.1.6.1 (EE. UU.) |
| Trabajo de pie liviano | 50 a 100 mm bajo el codo | CCOHS; `alturas.md` |

Los 1500 mm son solo entre máquinas por donde circulen personas: no valen para cualquier pasillo. El artículo 1 transitorio exceptúa los lugares de trabajo que ya funcionaban cuando se publicó la exigencia.

## Errores comunes

- Repisa sin apoyo, o pata que no llega al piso.
- Dar por dicho un espesor, una calidad de acero o una altura que es del dibujo.
- Tomar una norma de EE. UU. como exigencia chilena: se nombra de dónde es.
- Cambiar un producto de marca.

## Casos resueltos

- "Un mesón de 180 con repisa y respaldo" → mesón de 1800 con `shelf` y `splashback`; fondo y alto quedan como supuestos.
- "Ponle las patas más altas" → pregunta cuánto, o cambia el alto si lo dijo.
- "Pega la campana a 1,90" → borde inferior a 1900; no se comenta nada salvo que quede a más de 1200 sobre la cocción.

Detalle, con páginas: `acero.md`, `higiene.md`, `alturas.md`, `campanas.md`. La app carga solo esta guía.

## Uniones y estructura (por confirmar con el arquitecto)

- Toda repisa se apoya en pilares, patas o soportes de muro.
- Un mesón sin patas queda sobre muro o base: se hace lo más probable, sin preguntar.
- Qué cargas, anchos máximos de repisa sin apoyo y perfiles usa. Hasta que él lo diga, no se sugiere ningún número.

## Cuándo preguntar

Solo si hay de verdad dos lecturas que cambian el resultado. Lo más probable se hace: él puede deshacerlo con un toque. Lo que no dijo se queda como está.
