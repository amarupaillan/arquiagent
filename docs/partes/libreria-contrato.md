# Librería: contrato para las pantallas y la maqueta

Todo cuelga de `/api`. Los errores vienen como `{ error: { code, message } }` y `message` se puede mostrar tal cual. Los `POST` aceptan `x-request-id`, igual que los de `/planos`. Tipos en `apps/web/lib/library/types.ts`.

| Pedido | Entra | Sale |
|---|---|---|
| `GET /libreria?texto=&familia=&ids=` | `familia`: `equipment`, `furniture`, `lighting`, `decoration`. `ids`: productos de un plano, separados por coma (máximo 100) | `{ products: Product[] }`: lo guardado y después las piezas genéricas (`id` = `base:…`, `generic: true`) |
| `POST /libreria/buscar` | formulario con `said` (texto, máximo 200) y/o `photo` (JPEG, máximo 8 MB) | `{ id, query, candidates: Candidate[], internet, polyhaven }` |
| `POST /libreria/buscar/[id]/leer` | `{ option }`: posición en `candidates` | `{ candidate }`. Deja permitido ese sitio y lee su página |
| `GET /libreria/buscar/[id]/foto/[n]` | posición en `candidates` | la foto de esa opción, si `candidate.photo` no es null |
| `POST /libreria/guardar` | `{ search, option, name?, category?, dims? }` | `{ product, repeated, missing }`. `missing`: `photo` o `model` que no se pudo bajar; guardar de nuevo lo reintenta |
| `PATCH /libreria/[id]` | `{ name?, dims?, confirmed?: true }` | `{ product }`. Confirmado ya no se cambia (409) |
| `DELETE /libreria/[id]` | | 204. Lo que está en un plano no cambia |
| `GET /libreria/[id]/archivo/foto` o `/modelo` | | el archivo |
| `POST /planos/[id]/equipo` | `{ product, at: {x, y}, rotation?, view, seen, selected? }`; `at` es el centro, en mm del plano | lo mismo que `/cambio`, más `piece` (id de la pieza nueva). 422 `NO_SIZE`: faltan medidas; 422 `TOO_BIG`: más de 5 m por lado |

## Qué mostrar

- `candidate.state`: `read` (listo para guardar), `blocked` (falta que la persona permita el sitio: botón que llama a `leer`), `failed` (no abrió).
- `candidate.dims === null`: hay que pedir las medidas. Con `dimsUnclear`, la página dice más de un tamaño.
- `candidate.photo` no se carga directo: use la ruta de la foto. Si no, el otro sitio sabe quién la mira.
- `candidate.saved`: ya está en la librería, con ese id.
- `internet`: `ok`, `not_connected` (falta la clave), `limit` (se usó el tope del día), `failed`.
- `ready` o `model3d.ready`: hay archivo 3D para la maqueta. Sin él se dibuja la forma genérica con las medidas reales.
- `attribution` y `source` se muestran siempre: Poly Haven pide el crédito visible.

## Arrastrar

`placeProduct(doc, product, { id, at, rotation })` en `apps/web/lib/library/place.ts` es puro y corre en el navegador: da las órdenes para dibujar la sombra con `runCommands`, y es lo mismo que calcula el servidor. Cerca de un muro (menos de 40 cm) la pieza se apoya en él. Con `rotation` queda donde se soltó.

## Archivos 3D en la maqueta

`placeModels(plan, solids, models)` en `@arquiagent/scene-core` devuelve `{ entity, url, matrix }` por pieza. `matrix` va directo a `matrix.fromArray` (metros, Y arriba, 16 números por columnas), con `matrixAutoUpdate = false`. Mientras el archivo carga, o si falla, se dejan los sólidos de esa pieza. `models` se arma con `GET /libreria?ids=` y los productos con `model3d.ready`: clave el id del producto, valor `{ url, bounds }`.

## Variables del servidor

| Nombre | Para qué | Sin ella |
|---|---|---|
| `FIRECRAWL_API_KEY` | buscar en internet | el buscador usa solo Poly Haven y lo dice |
| `FIRECRAWL_USD_PER_CREDIT` | precio para el registro de costos | 0,006 |
| `AI_MODEL_LIBRARY` | modelo que mira la foto | `claude-sonnet-5-6` |
| `ARQUIAGENT_DEMO_FIND=real` | que la demostración busque de verdad | usa tres páginas de mentira |

El tope es el mismo de la IA (`AI_DAILY_LIMIT_USD`).
