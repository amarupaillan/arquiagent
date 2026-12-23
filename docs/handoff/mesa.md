# Entrega: mesa (trabajo F del plan nocturno)

Rama `claude/blissful-mayer-xtxlrn`, al día con la integración (`claude/nifty-sagan-v4eh6o`, `9f8155e`). Fecha: 2026-12-23. No hay PR, migraciones ni gasto en IA.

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

1. **Reglas, sin costo.** Las terminaciones las leen las reglas de la integración, que ya arman palmetas de cualquier color y medida. "Ok", "No aparece" y "la segunda" se contestan al tiro.
2. **Si no cabe,** calcula cuánto sí cabe y lo ofrece, sin IA.
3. **Modelo chico** (`AI_MODEL_COMMAND`) y, si duda, **el grande** (`AI_MODEL_SOLVE`, por defecto `claude-opus-5-5`), con el plano y lo conversado.
4. **Si nada sirve,** o se llegó al tope del día, opciones concretas para tocar. Con el tope, lo dice.

Lo que contesta la IA se revisa con el mismo cálculo de siempre: van todos los pasos o ninguno. Solo se propone directo lo que él dijo con sus palabras; lo demás se pregunta. Todo queda en azul, por aceptar, también las terminaciones. La IA no tiene ninguna orden para aprobar, publicar, enviar ni renderizar.

![Asistente, horizontal](mesa/asistente-1180.jpg)
![Asistente, vertical](mesa/asistente-820.jpg)

## Medición: 30 frases

En `apps/web/evals/resolver.json`, cada una con lo que debería pasar: 12 simples, 10 con intención y 8 ambiguas. Son las 4 que le fallaron al papá y 26 inventadas por un agente. **Sin IA**, solo reglas:

| Resultado | Simples | Con intención | Ambiguas |
|---|---|---|---|
| Hizo o preguntó lo que debía | 10 | 2 | 1 |
| Dejó algo que tocar, pero le falta la IA | 0 | 2 | 1 |
| Pasó al lector grande (no medido) | 2 | 6 | 6 |
| Sin salida, o cambió algo que no se pidió | 0 | 0 | 0 |

- Tiempo de las 11 que no necesitan IA: 3 ms la del medio y 22 ms la más lenta. Es solo entender la frase, sin red, base ni dibujo.
- Reemplazan a las 30 de la primera entrega, así que los números no se comparan entre sí.
- **Costo estimado** de las 19 que llegan a la IA: USD 0,0007 por frase si alcanza la primera llamada y USD 0,009 si se hacen todas. No cuenta al lector grande.
- **La IA de verdad no se probó.** En el Mac: `node --conditions=react-server apps/web/evals/resolver.ts --ia` (usa la suscripción, tope de 40 llamadas). Mide el tiempo de cada frase.
- Al correrlas apareció que "bote esta pared" se iba al lector grande. Ya lo entienden las reglas.

El paso siguiente está diseñado, sin construir, en `docs/partes/asistente-general.md`.

## Revisión independiente

La hizo un agente que no escribió el código: 11 hallazgos, todos corregidos. Los nuevos casos de frases y de pantalla tienen prueba; el del render en "Todo junto" (10) se corrigió sin una prueba propia. Lo corregido no pasó por una segunda revisión, y la unión con la integración tampoco.

Los más serios eran terminaciones puestas sin preguntar: "cámbiela de 30x60 a 20x20" dejaba la de 30x60, y "no le ponga cerámica" la podía poner si la IA se equivocaba. Ahora una terminación de la IA se pone directo solo si la frase dice el material, el lugar y la altura, y no lleva un "no".

## Dos fallas que encontró el recorrido completo

1. **"Borrador" antes de guardar.** Al aceptar, la cabecera dice "Guardando…" y pasa a "Borrador" solo cuando el servidor lo confirma. Si falla, vuelve a "Propuesta" y lo dice. Recargar o cerrar mientras guarda pregunta antes, y lo que ya se había mandado llega igual. Falta verlo en el iPad: Safari puede no preguntar. Si se recarga antes de que "Está bien" alcance a salir, el cambio sigue ahí como propuesta, por aceptar.
2. **La pregunta repetida.** Con el Asistente a la vista sale solo ahí, con su botón "Ninguna"; sobre el plano queda "Falta su respuesta". Con el panel recogido o en otra pestaña, sale solo sobre el plano.

El tramo 1 del recorrido (`apps/web/tour/recorrido.spec.ts`, rama `recorrido-completo`) contestaba en la copia sobre el plano: hay que quitar la línea `.getByRole("region", { name: "Plano" })`. Con ese cambio pasan los 18 tramos sobre esta rama.

## Falta

- Probar en el iPad con el dedo y el lápiz. Aquí se probó en Chromium con pantalla táctil simulada.
- Medir las 30 frases con la IA de verdad, y cambiarlas por frases reales del papá.
- El calce del croquis se guarda solo en ese equipo, porque la base no tiene dónde.
- Las pruebas e2e no se corrieron: necesitan Supabase.

## Decisiones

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

## Unión con la integración

- **Terminaciones:** manda lo de la integración: viven en el plano y quedan en azul. Se borraron `tiles.ts` y las funciones que esta rama había puesto en la maqueta.
- **Lo que nadie entiende:** donde la integración decía "En la maqueta puede…", ahora se busca cómo resolver.
- **Propiedades:** sin pieza elegida ya no repite la lista. Está a la izquierda, en Piezas.
- **Lápiz:** el botón de la barra sirve también en la maqueta, para rodear piezas.
- **Capas nuevas** (instalaciones): se agregan a `LAYERS`, en `left-bar/layers.ts`.

## Últimos resultados

- `apps/web`: tipos y eslint sin errores, 2.678 pruebas pasan y 1 se salta, `pnpm build` compila.
- `scene-core` 916, `plan-core` 578, `ops-schema` 172, `scene-view` 76, `ai-adapter` 58, `scene-render` 43 y `plan-contract` 12: todas pasan. En `scene-core` se saltan 41.
- semgrep, como en el CI: 3 hallazgos, ninguno en archivos de esta rama. Dos son de la configuración de npm y pnpm y uno de Python; ver `avisos.md`.
- En la app, a 1180 × 820 y 820 × 1180: las 4 frases que fallaban, elegir "la segunda", Capas y Todo junto. Rodear piezas, solo a 1180 × 820.
- Las dos fallas de arriba, a los dos tamaños, con el guardado lento a propósito y recargando justo al aceptar. Los 18 tramos del recorrido completo pasan con el cambio de una línea.
- Los números de los otros paquetes y el semgrep del repo completo son de antes de estos dos arreglos, que solo tocan `apps/web`; en lo tocado, semgrep da 0.
- Sin probar: iPad, IA de verdad, pruebas e2e con Supabase y las pruebas de los servicios de Python.
- Las fotos de arriba son de antes de la unión.
