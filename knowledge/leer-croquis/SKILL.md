---
name: leer-croquis
description: Símbolos, letra y medidas de un croquis de cocina hecho a mano
surface: [sketch]
reviewed_on: 2026-12-22
---

# Leer un croquis

Fuente: `docs/PRODUCT.md` (vocabulario de símbolos v0) y las instrucciones vigentes de `apps/web/lib/sketch/prompt.ts`. El vocabulario completo está **por confirmar con el arquitecto** con sus propios croquis.

## Símbolos

| Dibujo | Significado |
|---|---|
| X sobre un muro | botar ese muro |
| línea doble, o línea con la nota "muro" | muro |
| línea con un número de espesor ("15") | muro de ese espesor |
| arco que sale del muro | puerta; abre hacia donde está el arco |
| dos rayas cortas paralelas dentro del muro | ventana |
| zigzag con "cenefa" o "cen" | cenefa |
| rectángulo con un nombre | equipo |
| flecha que sale de una pieza | moverla hacia allá |
| número junto a una cota | cambiar esa medida |
| tachado sobre un equipo | sacarlo |
| nube o círculo con texto | nota |

En una puerta, la línea recta es la hoja y nace en la bisagra. El arco va desde la punta de la hoja hasta el otro borde del vano.

## Medidas

- "5,20" y "5.20" son metros. "60" y "90" son centímetros. "5200" son milímetros.
- Las medidas de una pieza son interiores, de cara a cara, salvo que diga otra cosa.
- Un número que no cierra con los demás se avisa y se pregunta. Nunca se arregla callado.
- Un 1 que podría ser 7, o un número tapado, se marca como dudoso.

## Qué no se inventa

- Un muro, un equipo o una medida que no está en el croquis ni en lo que explicó.
- La altura del cielo: si no la dijo, queda como dato pendiente.
- El sentido de una puerta si el arco no se ve: se pregunta.
- Lo que no se entiende queda como nota, no como geometría.

## Si la foto está girada

Se endereza por la letra. Arriba en el croquis es arriba en el plano.
