# Leer un plano de CAD: pedido y respuesta (versión 1)

La app web llama `python -I -m cad_worker.plan_import` con el pedido por la entrada estándar y recibe
la respuesta por la salida estándar, las dos en JSON UTF-8. Código 0: hay respuesta. Código 2: el
archivo se rechaza y la salida es `{"error": "motivo en español, para mostrar"}`. Otro código: falla.

## Pedido

```jsonc
{
  "path": "/tmp/…/plano.pdf",      // archivo temporal que escribió la app
  "kind": "pdf",                    // "pdf" | "dxf"
  "page": null,                     // página desde 0; null: la elige el lector (la que tiene más dibujo)
  "area": null,                     // [x0, y0, x1, y1] en unidades del trazo: leer solo esa zona
  "scale": null                     // null: deducirla. O una de estas:
  // { "kind": "measure", "a": [x, y], "b": [x, y], "mm": 3200 }  puntos en unidades del trazo
  // { "kind": "ratio", "n": 50 }                                  solo PDF: impreso a 1:50
  // { "kind": "unit", "unit": "mm" | "cm" | "m" | "in" | "ft" }   solo DXF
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
  "pages": [                        // un DXF tiene una sola: el espacio modelo
    { "index": 0, "width": 2384, "height": 1684, "content": "vector", "items": 5120 }
  ],                                // content: "vector" | "scan" | "empty"; items: objetos de dibujo
  "page": 0,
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
      "kind": "equipment",          // "wall" | "door" | "window" | "pass" | "equipment" | "column" | "room"
      "name": "Cocina 4 quemadores",  // equipos y recintos; "" en el resto
      "sure": "read",               // "read" | "assumed" (assumed: revisar)
      "why": "",                    // si es assumed, por qué, en español y corto
      "clues": ["COC-4Q"]           // textos o nombre de bloque de donde salió: para pedirle ayuda a la IA
    }
  ],
  "dims": [                         // cotas escritas en el plano, contra lo medido en el dibujo
    { "text": "3,20", "mm": 3200, "measured": 3200, "ok": true, "a": [x, y], "b": [x, y] }
  ],
  "notes": ["texto en español para mostrar"]
}
```

- `unknown`: un equipo sin nombre sale con `name: "Equipo"`, `sure: "assumed"`.
- Quitar una pieza: se sacan las ops con ese `id`; si es un muro, también sus `opening.add` (`wall_id`).
- Cambiar un nombre: `label` del `equipment.place`, o `text` del `note.add` si es un recinto.
- El mismo archivo con el mismo pedido da siempre la misma respuesta (los ids no cambian).
