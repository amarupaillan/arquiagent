# Componentes editables por partes

Rama `maqueta-edicion-libre` (empezó en el iMac y siguió en la nube). Pedido de Amaru del 2026-12-22, 23:09 a 23:16. Este documento es el contrato con la rama `maqueta-materiales-pisos` (MacBook). El esquema está en `packages/ops-schema/src/component.ts`; si algo no calza, manda el esquema.

## La idea

Un equipo no es un bloque: es un árbol de tres niveles.

```
pieza                 e1            estantería
├── grupo             shelf         los niveles          count: 4
│   ├── parte         shelf_1       el de más abajo      rejilla
│   ├── parte         shelf_2                            lámina
│   └── parte         shelf_4       el de más arriba     ganchos para bandejas
└── grupo             post          los parantes
```

- El generador dibuja lo normal según el tipo y las medidas. `component` guarda **solo lo que se aparta**.
- Lo que dice la parte manda sobre su grupo, y el grupo sobre la pieza. `partSpec(component, "shelf_2")` lo resuelve.
- Los niveles se cuentan **desde abajo**; puertas, tazas y perillas, desde la izquierda mirando de frente.

## Qué guarda cada parte

Va en `Equipment.component`, `Opening.component` (puertas y ventanas) y `Wall.component`, dentro del plano. No hace falta migración para esto.

```json
{
  "material": "acero-inox-304",
  "parts": {
    "shelf":   { "count": 4 },
    "shelf_1": { "surface": { "kind": "grid", "pitch": 25, "bar": 4 } },
    "shelf_2": { "material": "cobre" },
    "shelf_4": { "surface": { "kind": "hooks" } }
  }
}
```

| Campo | Qué es |
|---|---|
| `count` | cuántas hay; solo en el grupo |
| `surface` | `solid`, `grid` (rejilla), `bars`, `perforated`, `frame`, `rails` (correderas), `hooks` (ganchos), con `pitch` (separación real) y `bar` (grosor), en mm |
| `material` | id de texto de un material; ver abajo |
| `hidden` | la parte no está |
| `z`, `size`, `shift` | altura, medidas y corrimiento, en mm |
| `shape` con `cut: true` | saca material en vez de ponerlo: una hendidura en la cubierta. Corta láminas rectas; si no toca ninguna, se dice |
| `shape` | parte agregada que el generador no trae: caja o tubo, ubicado respecto de los bordes |
| `name` | cómo la llama la persona |
| `approx` | se dibuja parecida, no igual; dice en qué se aparta |

## Material: qué hace cada rama

**El formato.** `material` es un id de texto: minúsculas, números, `-` o `_`, hasta 60 caracteres (`MaterialId`). Ejemplos: `cobre`, `acero-inox-304`, `acero_inoxidable`. No es una lista cerrada: un id que el catálogo todavía no tiene se guarda igual, la pieza se ve con su material de siempre y el asistente lo dice.

**Cómo llega al dibujo.** Cada `Solid` trae dos campos nuevos:

- `part`: el id de la parte (`shelf_2`). El `id` del sólido sigue siendo `<pieza>/<parte>…`.
- `material`: el que le toca, ya resuelto (parte, grupo o pieza). Sin dato: no se eligió.

**Orden que manda**, de más a menos: terminación de la escena sobre esa cara, sobre esa parte, sobre la pieza → `solid.material` → terminación del recinto (solo muros) → lo normal.

| Archivo | Lo toca |
|---|---|
| `packages/ops-schema/**`, `plan-contract/src/commands.ts`, `plan-core/src/resolve/**` | iMac |
| `scene-core/src/equipment/**`, `equipment.ts`, `types.ts`, `mesh.ts`, `engine/**` | iMac |
| `scene-core/src/finishes.ts`: una línea que busca `materialOf(solid.material)` | iMac |
| `scene-core/src/materials.ts`, `patterns.ts`, `uv.ts`, texturas en `scene-view` | MacBook |
| `scene-core/src/talk/**` (terminaciones y pisos) | MacBook. iMac no lo toca: un pedido sobre un equipo sale antes, en `workspace.tsx` |

Al MacBook le basta con que `materialOf(id)` conozca los ids nuevos: se ven solos en cada parte. Conviene que acepte también los sinónimos que escribe la IA (`acero-inox-304` → `acero_inoxidable`).

**Pedidos de material sobre una parte de un equipo** ("el lavamanos de cobre", "la segunda repisa de acero") los atiende esta rama y quedan en `component`, dentro del plano: con versión, Deshacer y propuesta en azul. Pisos, muros, cielos y palmetas los atiende la otra.

## La ficha en Propiedades

`pieceForm` (`plan-core/src/piece-form.ts`) arma el árbol de cada pieza con una tabla por tipo y lo que se dibuja (`pieceParts`). No usa IA. Cada casilla y cada botón manda la misma orden que el asistente, `set_component`.

| Ficha | Qué trae |
|---|---|
| Mesón | cubierta, patas, repisas, respaldo, hendiduras, uniones |
| Estantería y repisa mural | niveles uno por uno, pilares, soportes, uniones |
| Lavafondos y lavamanos | tazas, cubierta, llave, respaldo, patas, repisa, desagüe, uniones |
| Campana | filtros, ducto, ventilación |
| Muro | construcción, revestimiento, pintura, sus puertas y ventanas, desagüe, ventilación. El espesor está arriba, en Medidas |
| Cualquier otro equipo, puerta o ventana | las partes que se dibujan, más desagüe y ventilación en los equipos |

- **Otros modelos.** Todo equipo ofrece los de su mismo tipo que hay en la librería y caben en su lugar. Se cambia con un toque y la espalda queda donde estaba. En uno de marca es lo único que se puede hacer.
- **Uniones (`joint`).** Un collar por nivel en cada pilar o pata. No se ven hasta que se marcan, para que la pieza normal siga liviana.
- **Lo que se agrega** (desagüe, ventilación, hendidura) parte con ubicación y medidas supuestas, y se marca «≈ supuesto» hasta que alguien cambia una de sus medidas.

- **«Toda de cobre»** no alcanza a los vidrios, las perillas ni los quemadores, salvo que se les diga a ellos.

## Muros

`core` es la construcción, `cladding` el revestimiento y `paint` la pintura. Se ve el de más afuera, y en las dos caras: por ahora no se distingue una de otra. Un desagüe (`drain_1`) o una ventilación (`vent_1`) es un tubo que atraviesa el muro; se ve en la maqueta y todavía no en el plano 2D ni en el DXF. Si el muro se acorta y queda afuera, la maqueta lo avisa. Nichos y rejillas en un muro se rechazan: todavía no se dibujan.

El asistente lee estas frases con un muro elegido. Si lo nombra sin tocarlo y hay varios, pide tocar cuál. En la maqueta, las terminaciones («muros de cerámica blanca») las atiende antes la conversación de terminaciones.

## Piezas bloqueadas

El bloqueo se comprueba también en el resultado (`alteredProduct`): ninguna orden directa ni la IA que lee croquis puede cambiar la forma de un producto de marca que sigue siendo ese producto.

**Un producto de marca no se modifica: ni su forma, ni sus partes, ni su material.** Se reconoce en el plano sin mirar la librería: tiene `catalog_id`. En el código: `isLocked(equipment)` de `@arquiagent/ops-schema`.

La rama de materiales tiene que preguntarlo antes de poner una terminación sobre un equipo o una parte suya (`finish.set` con destino `e1`, `e1/…` o `e1:…`), y si está bloqueado, no ponerla. El aviso y las salidas son los mismos:

> «Horno Unox XEVC» es un producto de marca y no se modifica.

1. cambiarlo por otro modelo de la librería;
2. hacer una copia propia editable, que ya no es el producto de la marca: se le quita `catalog_id` y queda provisional.

## Etiquetas en la librería

| Etiqueta | Se ve como | Se edita |
|---|---|---|
| `certified` | Certificado de marca: marca, modelo y 3D del fabricante | no |
| `file` | Modelo 3D de un sitio libre, sin marca | no por partes: es un archivo |
| `own` | Propio | sí |
| `ai` | Generado por la IA | sí |
| `base` | Pieza genérica de muestra | sí |

Los propios y los generados llevan en el plano `library_id`, no `catalog_id`. Así no se confunden con un producto real y siguen contando como dato por confirmar.
