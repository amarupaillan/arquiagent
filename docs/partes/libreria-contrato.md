# Librería: contrato para las pantallas y la maqueta

Todo cuelga de `/api`. Los errores vienen como `{ error: { code, message } }` y `message` se puede mostrar tal cual. Los `POST` aceptan `x-request-id`, igual que los de `/planos`. Tipos en `apps/web/lib/library/types.ts`.

| Pedido                                        | Entra                                                                                                                        | Sale                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /libreria?texto=&familia=&ids=`          | `familia`: `equipment`, `furniture`, `lighting`, `decoration`. `ids`: productos de un plano, separados por coma (máximo 100) | `{ products: Product[] }`: lo guardado y después las piezas genéricas (`id` = `base:…`, `generic: true`)                      |
| `POST /libreria/buscar`                       | formulario con `said` (texto, máximo 200) y/o `photo` (JPEG, máximo 8 MB). Con `where=suppliers` busca solo en sus empresas  | `{ id, query, candidates: Candidate[], internet, polyhaven, suppliers }`                                                      |
| `POST /libreria/decir`                        | `{ said, where? }` (máximo 600): "Estas son las empresas: True, Rational y Unox. Busca abatidores"                           | `{ suppliers, added, full, unsure, searches }`. `searches` trae hasta 3 búsquedas con la forma de `buscar`                    |
| `GET /libreria/proveedores`                   |                                                                                                                              | `{ suppliers: [{ site, name }], suggested }`. `suggested`: las principales que falta agregar                                  |
| `POST /libreria/proveedores`                  | `{ name?, site? }`, al menos uno                                                                                             | `{ added, unsure }`. Agregar de nuevo un sitio le cambia el nombre. 409 `FULL`: caben 12                                      |
| `DELETE /libreria/proveedores/[site]`         |                                                                                                                              | 204. Lo guardado de esa empresa sigue en la librería                                                                          |
| `POST /libreria/buscar/[id]/leer`             | `{ option }`: posición en `candidates`                                                                                       | `{ candidate }`. Deja permitido ese sitio y lee su página                                                                     |
| `GET /libreria/buscar/[id]/foto/[n]`          | posición en `candidates`                                                                                                     | la foto de esa opción, si `candidate.photo` no es null                                                                        |
| `POST /libreria/guardar`                      | `{ search, option, name?, category?, dims? }`                                                                                | `{ product, repeated, missing }`. `missing`: `photo` o `model` que no se pudo bajar; guardar de nuevo lo reintenta            |
| `PATCH /libreria/[id]`                        | `{ name?, dims?, confirmed?: true }`                                                                                         | `{ product }`. Confirmado ya no se cambia (409). 409 `LOCKED`: es de marca. 409 `VARIANT`: otra medida de uno propio se hace en un plano                                                                               |
| `DELETE /libreria/[id]`                       |                                                                                                                              | 204. Lo que está en un plano no cambia                                                                                        |
| `GET /libreria/[id]/archivo/foto` o `/modelo` |                                                                                                                              | el archivo                                                                                                                    |
| `POST /libreria/buscar/[id]/precio` | | `{ quote }`: precio aproximado de lo que se buscó. Con foto ya viene en `buscar` |
| `POST /libreria/proveedores/[site]/modelos` | `{ said, allowed, permission? }`, o `{ run, code }` con el código que pidió el portal | 202 `{ desk }`. Entra con la cuenta y guarda los 3D; cómo va se lee en `desk.models` con `GET …/traer` |
| `POST /planos/[id]/equipo`                    | `{ product, at: {x, y}, rotation?, id?, view, seen, selected? }`; `at` es el centro, en mm del plano; `id`, el de la pieza nueva                              | lo mismo que `/cambio`, más `piece` (id de la pieza nueva). 422 `NO_SIZE`: faltan medidas; 422 `TOO_BIG`: más de 5 m por lado |

## Qué mostrar

- `candidate.state`: `read` (listo para guardar), `found` (sitio permitido, falta abrir la página: botón "Ver medidas" que llama a `leer`; guardar antes da 409 `NOT_READ`), `blocked` (falta que la persona permita el sitio: botón que llama a `leer`), `failed` (no abrió).
- `candidate.dims === null`: hay que pedir las medidas. Con `dimsUnclear`, la página dice más de un tamaño.
- `candidate.photo` no se carga directo: use la ruta de la foto. Si no, el otro sitio sabe quién la mira.
- `candidate.saved`: ya está en la librería, con ese id.
- `internet`: `ok`, `not_connected` (falta la clave), `limit` (se usó el tope del día), `failed`.
- `ready` o `model3d.ready`: hay archivo 3D para la maqueta. Sin él se dibuja la forma genérica con las medidas reales.
- `attribution` y `source` se muestran siempre: Poly Haven pide el crédito visible.

## Precios

- `candidate.price`: lo que dice su página, con moneda, si trae IVA (`included`, `excluded`, `unknown`) y la frase de donde salió.
- `quote.estimate.basis`: `model` es el mismo modelo; `similar`, equipos parecidos de al menos tres sitios. Hay que decir cuál de los dos es.
- `quote.estimate.offers` trae la página de cada precio y se muestra siempre. `estimate: null`: no hay un precio que sirva; `state` dice por qué.
- Los números los lee el código, no la IA. Las monedas no se mezclan ni se convierten.
- `needsPermission` al guardar: no se bajó nada, porque esa empresa pide permiso escrito y no está anotado.

## Etiquetas

`product.tag` dice de dónde salió: `certified`, `file`, `own`, `ai` o `base`. Reglas en `docs/partes/libreria-etiquetas.md`.

- `certified` se muestra con candado y su marca, y no se ofrecen cambios. Solo se completan las medidas si `dims` es null.
- `own` y `ai` traen `component` y `build` cuando se apartan de lo normal; la ficha los muestra en palabras. En el plano van con `library_id`, nunca con `catalog_id`.
- Para saber si un plano usa un producto hay que mirar los dos campos.

## Empresas donde se busca

- `suppliers` en una búsqueda dice cómo le fue a cada una: `ok` (con `found` opciones), `nothing` (se buscó y no tiene), `limit`, `failed`. Con `nothing` hay que decirlo: "Unox no tiene abatidores en su sitio".
- `unsure`: empresa que se nombró y cuyo sitio no se sabe. `options` trae hasta 4 sitios para elegir; al tocar uno se manda `POST /proveedores` con `{ name, site }`. Sin opciones, `why` dice el motivo y se pide la dirección.
- `full`: empresas que no cupieron en la lista (máximo 12).
- `internet: "limit"` puede venir con opciones: se usó el tope a media búsqueda y faltó abrir o mirar algo.
- 409 `NO_SUPPLIERS`: pidió buscar y la lista está vacía. Se muestran las sugeridas.
- `decir` acepta también el nombre solo ("horno combi"): la caja de texto manda siempre ahí. Con foto se usa `buscar`.
- `where` en `decir`: `suppliers` (lo normal) o `internet`. Si la frase nombra una empresa ("en Unox"), manda la frase.
- El texto de `decir` puede venir del dictado o del teclado. Se entiende con reglas, sin IA.

## Hablarle al plano

"Pon un horno combi contra el muro de la derecha" entra por `POST /planos/[id]/orden`, como cualquier orden, y contesta en el mismo formato: propuesta, pregunta con opciones o aviso. Para "acá", la pantalla tiene que mandar `hit` con el punto tocado; sin él, pregunta dónde. Lo guardado en la librería va antes que las piezas genéricas, y cuando se usa, la propuesta dice "Usé «X» de su librería".

## Arrastrar

`placeProduct(doc, product, { id, at, rotation })` en `apps/web/lib/library/place.ts` es puro y corre en el navegador: da las órdenes para dibujar la sombra con `runCommands`, y es lo mismo que calcula el servidor. Cerca de un muro (menos de 40 cm) la pieza se apoya en él. Con `rotation` queda donde se soltó.

## Archivos 3D en la maqueta

`placeModels(plan, solids, models)` en `@arquiagent/scene-core` devuelve `{ entity, url, matrix }` por pieza. `matrix` va directo a `matrix.fromArray` (metros, Y arriba, 16 números por columnas), con `matrixAutoUpdate = false`. Mientras el archivo carga, o si falla, se dejan los sólidos de esa pieza. `models` se arma con `GET /libreria?ids=` y los productos con `model3d.ready`: clave el id del producto, valor `{ url, bounds }`. Un componente propio no tiene archivo: se dibuja con sus partes.

## Variables del servidor

| Nombre                      | Para qué                             | Sin ella                                  |
| --------------------------- | ------------------------------------ | ----------------------------------------- |
| `FIRECRAWL_API_KEY`         | buscar en internet                   | el buscador usa solo Poly Haven y lo dice |
| `FIRECRAWL_USD_PER_CREDIT`  | precio para el registro de costos    | 0,006                                     |
| `AI_MODEL_LIBRARY`          | modelo que mira la foto              | `claude-sonnet-5-6`                       |
| `ARQUIAGENT_DEMO_FIND=real` | que la demostración busque de verdad | usa tres páginas de mentira               |
| `ARQUIAGENT_ACCOUNTS_KEY_FILE` | dónde está la llave que cifra las cuentas de proveedores | `~/.config/arquiagent/accounts.key`, que se crea sola |
| `ARQUIAGENT_FIND_BROWSER=1` | buscar en los sitios de la lista con navegador propio | se usa Firecrawl |
| `PORTAL_BROWSER_BIN` | ruta de Obscura, para buscar 3D con la cuenta | "Buscar 3D" dice que falta el navegador |
| `PORTAL_BROWSER` | `chrome` si `PORTAL_BROWSER_BIN` es Chrome | se toma como Obscura |

El tope es el mismo de la IA (`AI_DAILY_LIMIT_USD`).
