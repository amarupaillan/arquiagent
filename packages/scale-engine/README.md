# packages/scale-engine

De la forma al tamaño real. Recibe la geometría de un escaneo, que no tiene tamaño, y unas medidas conocidas (`ScaleReference`), y entrega milímetros con su error. Los formatos están en [`scan-contract`](../scan-contract).

Es código puro: sin IA, sin red y sin reloj. La fecha y los ids los pone quien llama. Corre igual en el teléfono, en el navegador y en Node.

## Qué ofrece

| Función                                   | Para qué                                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `rankReferences(geometry, references)`    | ordena las referencias por el error que dejarían en la pieza. Si no hay ninguna real, `ask` dice qué pedir |
| `updateScale(history, references, fecha)` | recalcula con **todas** las referencias y agrega una versión si algo cambió                                |
| `restoreVersion(history, número, fecha)`  | vuelve a una versión anterior, como versión nueva                                                          |
| `readHistory(json)`                       | lee lo que guardó `JSON.stringify(history)`, lo revisa y vuelve a calcular cada versión                    |
| `toSurveyResult(geometry, escala)`        | la pieza en milímetros, como `SurveyResultV2` válido                                                       |
| `compareProportions(bulto, ficha)`        | si un bulto tiene las proporciones de una ficha: `fits`, `differs` o `unknown`. No usa la escala           |
| `solveScale(references, anterior?)`       | lo mismo que `updateScale`, sin guardar nada: para mostrar antes de aceptar                                |

`updateScale` y `solveScale` responden uno de tres estados:

- `ok`: hay escala. `scale.references[0]` es la que más pesa, la que conviene nombrar. `scale.provisional` avisa que solo hay tamaños típicos. `ceiling` dice si la altura del cielo confirma o no calza.
- `conflict`: dos medidas no pueden ser ciertas a la vez. `conflicts` trae cuáles, cuánto difieren y cuál medir de nuevo (`measure_again`). Con `sure: false` no se puede saber cuál está mala (con dos medidas, nunca se puede): muestra las dos y no acuses a ninguna. La escala sigue siendo la anterior y el historial no cambia.
- `none`: ninguna referencia activa da tamaño. **No uses entonces la última versión del historial:** sigue ahí, pero salió de una referencia que ya no vale, por ejemplo la única, recién rechazada. Las medidas en milímetros se dejan de mostrar hasta que haya otra. Al volver a abrir la app, llama a `updateScale` con las referencias guardadas y mira `state`; no te guíes solo por el historial.

## De punta a punta

```ts
import { readFileSync } from "node:fs";
import { ScanGeometry, type ScaleReference } from "@arquiagent/scan-contract";
import {
  rankReferences,
  readHistory,
  type ScaleHistory,
  ScaleError,
  toSurveyResult,
  updateScale,
} from "@arquiagent/scale-engine";

const geometry = ScanGeometry.parse(
  JSON.parse(readFileSync("../scan-contract/fixtures/geometry-l-kitchen.json", "utf8")),
);

// La persona toca los dos extremos del horno y escribe su medida.
const oven: ScaleReference = {
  id: "r1",
  kind: "known",
  label: "el horno",
  target: "b1",
  a: { x: 0.64, y: 1.24, z: 0 },
  b: { x: 0.64, y: 1.96, z: 0 },
  real_mm: 900,
  real_error_mm: 3,
  scan_error: 0.003,
  status: "active",
};
console.log(rankReferences(geometry, [oven]).ranked[0]?.error_mm); // unos 27 mm en 5 m

let history: ScaleHistory = [];
let references = [oven];
({ history } = updateScale(history, references, new Date().toISOString()));

// Después mide el muro m6 completo con láser: de esquina a esquina.
const [from, to] = [geometry.corners[5]!, geometry.corners[0]!];
references = [
  oven,
  {
    id: "r2",
    kind: "laser",
    label: "el muro de la puerta",
    target: "m6",
    a: { x: from.x, y: from.y, z: 0 },
    b: { x: to.x, y: to.y, z: 0 },
    real_mm: 5000,
    real_error_mm: 2,
    scan_error: Math.hypot(from.sigma, to.sigma),
    status: "active",
  },
];

try {
  const next = updateScale(history, references, new Date().toISOString());
  history = next.history;
  if (next.state.status === "conflict") console.log(next.state.conflicts[0]?.measure_again);
} catch (error) {
  // Un dato imposible. La app elige la frase por el código.
  if (error instanceof ScaleError) console.log(error.code, error.ids);
}

const saved = JSON.stringify(history);
const { history: reread, state } = updateScale(
  readHistory(saved),
  references,
  new Date().toISOString(),
);
const current = reread.at(-1);
if (current && state.status !== "none") {
  const result = toSurveyResult(geometry, current);
  console.log(result.muros[5]); // { mm: 5000, con: "laser" }
  console.log(result.muros[0]); // unos 4000 mm, estimada, con su error y la referencia r2
}
```

## Lo que tiene que saber quien lo usa

- **Medida verificada.** Un muro lleva `con` solo si la referencia es `laser` o `tape`, su `target` es ese muro y sus puntos son las dos esquinas. Tienen que ser las esquinas exactas de la geometría, a la misma altura: si la persona midió el muro entero, copia las esquinas y no el punto que tocó.
- **`scan_error`** es cuánto se puede equivocar la distancia entre los dos puntos, en unidades del escaneo. Si los puntos son esquinas, `Math.hypot` de sus `sigma`; si son los lados de un bulto, su `sigma`; si los tocó un dedo, súmale ese error.
- **Medir lo mismo de nuevo** reemplaza la referencia (mismo `id`). Si hay dos entre los mismos dos puntos, se comparan entre sí, pero solo la más precisa entra en el promedio: las dos comparten el error de marcar esos puntos.
- **Las referencias las guarda la app.** El historial solo tiene las que dieron una escala: no las propuestas, ni las rechazadas, ni el cielo, ni las que están en conflicto. Después de `restoreVersion`, sigue con las `references` de esa versión.
- **`toSurveyResult` deja en neutro lo que la geometría no sabe:** el nombre de cada bulto («Bulto 1»), la bisagra (siempre `izquierda`), el espesor (`null`) y las instalaciones (ninguna). Un vano sin reconocer sale como ventana si no llega al piso, y como paso si llega. Quien lo sabe lo reemplaza: los bultos conservan su `id`, y los vanos, el orden de la geometría.
- **Nada viene redondeado.** Se redondea al mostrar.
- Los errores son una desviación estándar. Una contradicción es pasar de 3 (`MAX_SIGMAS`).

## Pruebas

```bash
cd packages/scale-engine && pnpm test
```
