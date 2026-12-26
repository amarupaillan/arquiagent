# Leer un plano de CAD: pedido y respuesta (versión 1)

La app web llama `python -I -m cad_worker.plan_import` con el pedido por la entrada estándar y recibe
la respuesta por la salida estándar, las dos en JSON UTF-8. Código 0: hay respuesta. Código 2: el
archivo se rechaza y la salida es `{"error": "motivo en español, para mostrar"}`. Otro código: falla.

## Pedido

```jsonc
{
  "path": "/tmp/…/plano.pdf", // archivo temporal que escribió la app
  "kind": "pdf", // "pdf" | "dxf" | "dwg" | "dwfx" | "svg" | "photo"
  "page": null, // página desde 0; null: la elige el lector (la que tiene más dibujo)
  "area": null, // [x0, y0, x1, y1] en unidades del trazo: leer solo esa zona
  "scale": null, // null: deducirla. O una de estas:
  // { "kind": "measure", "a": [x, y], "b": [x, y], "mm": 3200 }  puntos en unidades del trazo
  // { "kind": "ratio", "n": 50 }                                  solo si scale_by es "ratio": impreso a 1:50
  // { "kind": "unit", "unit": "mm" | "cm" | "m" | "in" | "ft" }   solo si scale_by es "unit"
}
```

## Respuesta

```jsonc
{
  "version": 1,
  "kind": "pdf",
  // ready: se pudo leer. needs_scale: hay dibujo y falta la escala (ops, pieces y dims vacíos).
  // scanned: PDF sin líneas, solo imagen (seguir por el camino de la foto). empty: no hay dibujo.
  "status": "ready",
  "pages": [                        // un DXF o DWG tiene una sola: el espacio modelo
    { "index": 0, "width": 2384, "height": 1684, "content": "vector", "items": 5120 }
  ],                                // content: "vector" | "scan" | "empty"; items: objetos de dibujo
  "page": 0,
  // Cómo se puede corregir la escala, además de marcar una medida: "ratio" (hoja en su tamaño real),
  // "unit" (DXF y DWG) o null (hoja de tamaño desconocido: SVG en píxeles o DWF convertido).
  "scale_by": "ratio",
  "scale": {                        // null si status no es "ready"
    "mm_per_unit": 17.638889,       // milímetros reales por unidad del trazo
    "ratio": 50,                    // 1:50 si es PDF; null si no es una escala conocida o es DXF
    "source": "dimensions",         // "dimensions" | "printed" | "units" | "measure" | "ratio"
    "agree": 11, "total": 12,       // cotas que calzan con esta escala, de las que se pudieron medir
    "sure": true,                   // false: pedir que la confirme antes de crear
    "text": "Escala 1:50. 11 de 12 cotas calzan."
  },
  "trace": {                        // el dibujo original, Y hacia abajo, origen arriba a la izquierda
    "width": 2384, "height": 1684,
    "paths": [[x0, y0, x1, y1, x2, y2]],   // polilíneas
    "texts": [{ "text": "COCINA", "x": 10, "y": 20, "size": 8, "angle": 0 }],  // centro del texto
    "truncated": false              // true: se omitieron líneas por ser demasiadas
  },
  // Operaciones de ops-schema, en mm: mm = trazo × mm_per_unit. Se aplican en orden sobre un plano vacío.
  "ops": [{ "op": "wall.add", "id": "w1", "a": { "x": 0, "y": 0 }, "b": { "x": 4000, "y": 0 }, "thickness": 150, "kind": "existing" }],
  "pieces": [                       // una por cada id de ops (muros, vanos, equipos, pilares, nombres de recinto)
    {
      "id": "e3",
      "kind": "equipment",          // "wall" | "door" | "window" | "pass" | "equipment" | "furniture" | "plant" | "column" | "room"
      "name": "Cocina 4 quemadores",  // equipos y recintos; "" en el resto
      "sure": "read",               // "read" | "assumed" (assumed: revisar)
      "why": "",                    // si es assumed, por qué, en español y corto
      "clues": ["COC-4Q"]           // textos o nombre de bloque de donde salió: para pedirle ayuda a la IA
    }
  ],
  "dims": [                         // cotas escritas en el plano, contra lo medido en el dibujo
    { "text": "3,20", "mm": 3200, "measured": 3200, "ok": true, "a": [x, y], "b": [x, y] }
  ],
  "questions": [                    // lo escrito en la planta que no se pudo unir a una pieza
    // kind: code | text. `subject` es lo escrito; con `kind` identifica la pregunta. `at`: en el trazo.
    { "kind": "code", "subject": "K200", "text": "No encontré la pieza del código K200. ¿Cuál es?", "at": [[x, y]] }
  ],
  // Opcional: la ficha de equipos que viene en la misma hoja, fuera de la planta. Igual que `codes`.
  "sheet": { "items": [], "unclear": [], "columns": [], "details": [] },
  "notes": ["texto en español para mostrar"]
}
```

- `photo` (HEIC o TIFF) no se lee como plano. Responde `{"version": 1, "kind": "photo", "jpeg": "…base64"}`.
- `codes` es el listado de equipos, con `"as": "pdf" | "xlsx" | "csv"`. Responde
  `{"items": [{"code": "K23", "name": "Mesón"}], "unclear": ["K7"]}`. Un código sin letra («23») vale para
  todas las zonas; `unclear` son los que salen con dos nombres distintos. Si no se sabe qué columna trae
  el nombre (puede ser la marca o la zona), `items` va vacío y `columns` trae lo que daría cada una:
  `[{"title": "", "items": […], "unclear": […]}]`.
- Si es la ficha completa, con sus títulos, `details` trae lo demás de cada código:
  `[{"code": "K23", "brand": "…", "model": "…", "quantity": 2, "size": "85x78x105", "mm": {"w": 850, "d": 780, "h": 1050}}]`.
  Lo que no dice va `null`. `mm` solo va si la ficha dice la unidad; `size` es lo escrito. Un código en
  varias filas suma sus cantidades; lo que se contradice (otra marca, otra medida) queda `null`.
- Un PDF con `arquiagent-dwf` en su Creator viene de un DWF: el tamaño de la hoja no es el real y la
  escala impresa no se usa.
- `unknown`: un equipo sin nombre sale con `name: "Equipo"`, `sure: "assumed"`.
- Códigos de la oficina («K23»: zona y número): van primero en `clues`. Sin listado en la hoja el equipo
  sale como «Equipo K23», `assumed`; el tipo no se deduce del número.
- Si la oficina no usa letras, el código es el número solo («10»): dentro del equipo, con línea guía o en
  un globo o cuadro (que no es otra pieza). Con letras en la planta, un número solo se ignora. Una cota o
  la medida de un lado no es un código. La pantalla pregunta una vez por código, con cuántas veces está.
- Quitar una pieza: se sacan las ops con ese `id`; si es un muro, también sus `opening.add` (`wall_id`).
- Cambiar un nombre: `label` del `equipment.place`, o `text` del `note.add` si es un recinto.
- El mismo archivo con el mismo pedido da siempre la misma respuesta (los ids no cambian).

## Cuándo la escala es segura

`sure: true` pide, a la vez: tres cotas o más que calcen, con dos valores distintos o más; la mitad de las cotas de acuerdo; y que no haya otra lectura igual de buena. Si «3200» puede ser milímetros o centímetros, si el archivo declara otra unidad que la de sus cotas o si se leyó solo un trozo sin unidad declarada, va `sure: false` y la pantalla pregunta el tamaño. En metros, un entero suelto («1», «2») no cuenta como cota: suele ser el número o la cantidad de un equipo.

## Mobiliario y plantas

Una silla, una mesa o una planta va como `equipment.place` con `group: "furniture"` o `group: "plant"`, y su pieza con el mismo `kind`. Sin `group` es un equipo de la cocina. Lo que lleva código o nombre escrito es siempre equipo. Una silla o una mesa contra un muro, una silla sin mesa y una mesa con una sola silla van con `sure: "assumed"`, y siguen en la cotización hasta que alguien las confirme. Si la persona dice que es un equipo (`Changes.equipment`) o le pone un nombre que no es de mueble (`isFurnitureName`, en `plan-core`), pierde su `group`. Lo que quedó dudoso se ve con su nombre en el plano ya creado, sale en «Revíselo» y se confirma en Propiedades. Un ventanal de más de 6 m va en varias ventanas seguidas.

## Avance (opcional)

El pedido puede traer además `progress_path`, una ruta de la carpeta temporal: el lector va
agregando ahí una línea JSON por cada pasada o zona terminada, con la forma de
`docs/coordinacion/contratos/lectura-por-capas.md`. El aviso `open` trae además
`sheet: {page, pages, scale, trace}`. La respuesta completa manda sobre los avisos. Sin escala no
hay avisos. Hoy la lectura va por pasadas: `zones.py` existe, pero `read.py` todavía no lo usa.

La pantalla pide el avance con `Accept: application/x-ndjson` y recibe esos avisos, más
`{"t": "beat"}` cada 15 s y, al final, `{"t": "done", "reading"}` o `{"t": "error", "error"}`
(`apps/web/lib/imports/progress.ts`).

## Recortes para la IA

`kind: "crops"`. `path` es un JSON: `{"trace": …, "walls": [[[x, y]…]…], "crops": [{"id", "box": [x0, y0, x1, y1], "marks": [{"n", "points": [[x, y]…]}]}]}`, todo en unidades del trazo. Un solo punto en `points` es un texto sin pieza. Responde `{"version": 1, "kind": "crops", "crops": [{"id", "png": "…base64"}]}`. Máximo 16 recortes. El lector solo dibuja: la llamada a la IA la hace la app (`apps/web/lib/imports/crops.ts`).
