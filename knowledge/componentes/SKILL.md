---
name: componentes
description: Cómo se arma una pieza a medida: partes, uniones y espesores
surface: [scene, plan]
reviewed_on: 2026-12-24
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

## Uniones y estructura (por confirmar con el arquitecto)

- Toda repisa se apoya en pilares, patas o soportes de muro.
- Un mesón sin patas queda sobre muro o base: se hace lo más probable, sin preguntar.
- Qué cargas, anchos máximos de repisa sin apoyo y perfiles usa. Hasta que él lo diga, no se sugiere ningún número.

## Cuándo preguntar

Solo si hay de verdad dos lecturas que cambian el resultado. Lo más probable se hace: él puede deshacerlo con un toque. Lo que no dijo se queda como está.
