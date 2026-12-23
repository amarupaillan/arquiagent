# Entrega: mesa (trabajo F del plan nocturno)

Rama `claude/blissful-mayer-xtxlrn`, desde `main` (`16c03b5`). Fecha: 2026-12-23. No hay PR, merges, migraciones ni gasto en IA.

> El plan pedía partir de la "base 2" de `integracion-nocturna`. Amaru pidió partir de `main`, así que los choques con las otras ramas están abajo, en "Para integrar".

## Hecho

### 1. `barra-izquierda`

Herramientas, equipos, capas y piezas en una barra a la izquierda del plano, la maqueta y la vista junta.

- Cada botón lleva su nombre escrito. La barra se recoge, y se recuerda en ese equipo.
- **Capas:** medidas, nombres, equipos y "campanas, cenefas y vigas". Esconder es solo de la pantalla: PDF, DXF y render salen completos. Al volver a abrir el plano se ve todo otra vez, a propósito.
- **Piezas:** la lista de lo que hay; tocar una la marca en el dibujo.

![Barra y capas, horizontal](mesa/barra-1180.jpg)
![Barra y capas, vertical](mesa/barra-820.jpg)

### 2. `vista-todo-en-uno`

Botón **Todo junto**: plano a la izquierda; maqueta (o último render) y croquis a la derecha. En vertical se apilan.

- Elegir una pieza la marca en los tres dibujos.
- El croquis se calza una vez tocando 4 esquinas. La marca sobre la foto dice que es aproximada.
- El último render dice de qué versión es y si el plano ya cambió.
- Un plano de 90 equipos colgaba la pantalla más de 20 segundos. Ahora abre en unos 3, y con más de 30 equipos los nombres que no caben aparecen al acercarse.

![Todo junto, horizontal](mesa/junto-1180.jpg)
![Todo junto, vertical](mesa/junto-820.jpg)
![Con el último render, horizontal](mesa/junto-render-1180.jpg)
![Con el último render, vertical](mesa/junto-render-820.jpg)

### 3. `asistente-resuelve`

Ninguna frase termina ya en "No le entendí". El orden es:

1. **Reglas, sin costo.** "Ok" y "No aparece" se contestan al tiro. "Que sea de 20x20" conserva color, lugar y altura de lo último que se puso. Si la combinación no existe, ofrece las parecidas y dice en qué cambian.
2. **Si no cabe,** calcula cuánto sí cabe y lo ofrece, sin IA.
3. **Modelo chico** (`AI_MODEL_COMMAND`) y, si duda, **el grande** (`AI_MODEL_SOLVE`, por defecto `claude-opus-5-5`), con el plano y lo conversado.
4. **Si nada sirve,** o se llegó al tope del día, opciones concretas para tocar. Con el tope, lo dice.

Lo que contesta la IA se revisa con el mismo cálculo de siempre: van todos los pasos o ninguno. Solo se hace directo lo que él dijo con sus palabras; lo demás se pregunta. Lo del plano queda en azul, por aceptar. La IA no tiene ninguna orden para aprobar, publicar, enviar ni renderizar.

![Asistente, horizontal](mesa/asistente-1180.jpg)
![Asistente, vertical](mesa/asistente-820.jpg)

## Medición: 30 frases

En `apps/web/evals/resolver.json`: las 4 que le fallaron al papá de Amaru y 26 inventadas por un agente. **Sin IA**, solo reglas.

| Resultado | Antes | Ahora |
|---|---|---|
| Lo hizo como se esperaba | 3 | 7 |
| Preguntó, con opciones para tocar | 3 | 20 |
| Pasó a la IA que lee el plano entero (no medido) | 3 | 3 |
| "No le entendí", con el botón "Que lo vea la IA" | 10 | 0 |
| Un aviso, sin nada que tocar | 6 | 0 |
| Contestó otra cosa | 4 | 0 |
| Cambió algo que no se pidió | 1 | 0 |

Son 27 de 30 resueltas o preguntadas, que era la meta, y ninguna a medias. De esas 27, 20 son preguntas: con la IA prendida deberían bajar, pero falta medirlo.


- En 8 de las frases que debían terminar en pregunta vale cualquier pregunta con opciones. La prueba copia el camino de la pantalla; la pantalla misma se prueba aparte, en `tests/desk`.
- Las expectativas de 3 frases se corrigieron después de la primera corrida: suponían que la app no podía y sí podía ("corre la ventana 9 metros" ya la corre hasta el tope y lo dice).
- Las frases y las reglas las escribió el mismo agente. El número muestra que no quedan callejones sin salida, no qué tan bien le va a ir al papá.
- **La IA de verdad no se probó**: en la nube no hay claves. Se probó con respuestas de mentira. En el Mac: `node --conditions=react-server apps/web/evals/resolver.ts --ia` (usa la suscripción, máximo 40 llamadas).

**Costo por frase** (calculado por el largo del pedido y la tabla de precios, no medido): USD 0,0006 si alcanza el modelo chico y USD 0,026 si sigue al grande. De las 30 frases llegarían 9; las demás no cuestan. No incluye los reintentos. El tope diario de USD 5 cuenta todo.

## Revisión independiente

La hizo un agente que no escribió el código: 11 hallazgos, todos corregidos. Los nuevos casos de frases y de pantalla tienen prueba; el del render en "Todo junto" (10) se corrigió sin una prueba propia. Lo corregido no pasó por una segunda revisión.

Los más serios eran terminaciones puestas sin preguntar: "cámbiela de 30x60 a 20x20" dejaba la de 30x60, y "no le ponga cerámica" la podía poner si la IA se equivocaba. Ahora una terminación de la IA se pone directo solo si la frase dice el material, el lugar y la altura, y no lleva un "no".

## Falta

- Probar en el iPad con el dedo y el lápiz. Aquí se probó en Chromium con pantalla táctil simulada.
- Medir las 30 frases con la IA de verdad, y cambiarlas por frases reales del papá.
- Las terminaciones y el calce del croquis se guardan solo en ese equipo, porque la base no tiene dónde.
- Las pruebas e2e no se corrieron: necesitan Supabase.

## Decisiones

- El catálogo no tiene cerámica gris de 20 × 20. No se inventó: se ofrecen las parecidas.
- Un color pedido en el plano ofrece ir a la maqueta, porque el plano no dibuja colores.
- "Está bien" solo acepta un cambio con un sí claro ("sí", "ok", "dale"). Con "gracias" o "ya" pide tocar el botón.
- El plan de fases recomienda no sumar funciones mientras el papá prueba. Esto se hizo porque Amaru lo pidió; conviene mostrárselo cuando termine esa prueba.

## Cómo probar

```
cd apps/web
ARQUIAGENT_DEMO=1 pnpm demo:seed
pnpm demo     # http://127.0.0.1:3461/planos/de300000-0000-4000-8000-000000000101
```

1. Toque **Capas** y esconda los equipos. Toque **Recoger**.
2. Toque **Todo junto** y elija un equipo.
3. En **Maqueta** escriba: "los muros con cerámica blanca 30x60", "No, que sea el formato 20x20", "Gris claro, pero con palmetas de 20x20", "No aparece" y "Ok".

La demostración no usa IA: contestan las reglas.

## Para integrar

| Rama | Qué choca | Qué hacer |
|---|---|---|
| `maqueta-materiales-pisos` | Tiene su propio "que sea de 20x20", "no aparece" y "ok" en la maqueta | Que manden los suyos, que guardan en el plano. De aquí queda `lib/understand/solve/`, llamado cuando los suyos no contestan. Si esa rama arma palmetas de cualquier medida y color, sobra `tiles.ts` |
| `maqueta-edicion-libre` | Contesta frases sobre partes de una pieza, y un "ok" | Primero lo suyo y después `solveIt`. Sus órdenes se pueden sumar al esquema de `solve/reply.ts` |
| Instalaciones (trabajo E) | Capas nuevas | Agregarlas a `LAYERS` en `left-bar/layers.ts` |
| `lapiz-marcar-seleccion` | Usa el lápiz en la maqueta | Prender ahí el botón **Lápiz** de la barra |
| `lista-equipos-cotizacion` | Botón en el encabezado | Van los dos |
| `render-modal-realista`, `claude/focused-gates-4lw8ev` | `plan-view.tsx` y las vistas | Revisar **Todo junto** después de unir |

`SceneHandle` (en `scene-pane.tsx`) tiene cuatro funciones nuevas: `put`, `yes`, `context` y `home`.

## Últimos resultados

- Tipos y eslint de `apps/web`: sin errores.
- Pruebas de `apps/web`: 2173 pasan y 5 fallan. Las 5 son de `tests/costs-shared.test.ts`, que usa una fecha fija y falla igual en `main`.
- `plan-core`: 448 pasan. `scene-view`: 63 pasan. `scene-core`: 482 pasan y 1 falla porque aquí no está instalado Sculta; esta rama no toca ese paquete.
- semgrep, con las reglas generales y de TypeScript, sobre lo tocado en la app: 0 hallazgos.
- `pnpm build` de la app: compila.
- Las 4 frases que fallaban se probaron en la app a 1180 × 820 y 820 × 1180.
