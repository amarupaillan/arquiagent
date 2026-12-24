# services/cad-worker

Python. Consume la cola de trabajos (tabla `job`, W09) y entrega artefactos de CAD:

| Trabajo | Qué hace | Estado |
|---|---|---|
| `cad.export` con `format: "dxf"` | Plano (`revision.doc`) → DXF R2018 con ezdxf. Cada entidad lleva su ID estable en XDATA (`ARQUIAGENT`). Antes de publicar, ezdxf relee el archivo y lo compara con el modelo | Disponible |
| `cad.export` con `dwg` o `pdf` | — | **No disponible** (ver "Limitaciones") |
| `cad.import` con `kind: "dxf"` | DXF → calco vectorial SVG por capas. Lo que no se lee queda en `read_notes` | Disponible |
| `cad.import` con `kind: "dwg"` | DWG → DXF con `cadcraft-cli convert` (CADCraft v0.21.0, sha256 fijado) → calco | Requiere `CADCRAFT_CLI` |
| `cad.import` con `kind: "pdf"` (W31) | PDF vectorial → propuesta JSON (`ops` de `wall.add` / `opening.add`, recintos aparte) con escala deducida de cotas o calibrada. PDF escaneado → fondo PNG + calibración. Corre en subproceso acotado (tiempo, memoria, tamaño) | Disponible, **sin medir sobre planos reales** (ver "Limitaciones") |

## DXF y PDF de la app (`src/cad_worker/plan_sheet.py`, D54)

Comando que llama la app web, sin cola:

```sh
python -I -m cad_worker.plan_sheet < pedido.json > plano.pdf
```

- **Entrada** (JSON): `format` (`dxf` | `pdf`), `doc` (documento de `plan-core`), `sheet` (papel, escala y dibujo, los calcula `planSheet` de `plan-core`) y `title` (empresa, nombre, versión, fecha, estado). **Salida**: el archivo. Si algo falla, código 1 y el motivo por stderr.
- **DXF**: muros unidos en las esquinas y cortados en los vanos, por capas (D17); cotas de verdad en metros; un bloque por equipo con su nombre; una lámina a escala con viñeta, barra de escala y leyenda. Lleva el documento completo adentro (`ARQUIAGENT_DOC`), así que la vuelta es exacta.
- **PDF**: se dibuja desde ese mismo DXF con ezdxf y matplotlib (D29), en tamaño real de papel: 1 cm en la hoja 1:50 son 50 cm.
- **Y hacia abajo** (D31): `_up` es el único lugar que invierte el eje. `sheet_errors` relee el DXF y lo compara con el documento; un plano espejado o incompleto no se entrega.
- Letra Barlow incluida en `fonts/` (OFL): el PDF sale igual en cualquier computador.

Las elevaciones, los cortes y los planos de fabricación salen por `views_sheet.py`, que se usa igual (`python -I -m cad_worker.views_sheet`). Recibe las hojas ya resueltas por `scene-core/drawings`, con una lámina por hoja.

## Cola (`src/cad_worker/queue.py`, `consumer.py`)

- Reclamo con `SELECT … FOR UPDATE SKIP LOCKED` sobre `queued`, o sobre `running` cuyo latido venció.
- `attempts` es el token de propiedad: latido, cierre y fallo solo afectan la fila si el intento coincide. Un worker con lease vencido no puede cerrar un trabajo que ya tomó otro.
- Latido en hilo propio cada `CAD_JOB_HEARTBEAT_SECONDS`. Lease: `CAD_JOB_LEASE_SECONDS`.
- Error reintentable: vuelve a `queued` hasta `max_attempts`. Error determinista (`NonRetryableError`): `failed` de una vez.
- Los artefactos se nombran con la clave de idempotencia y se publican con `os.replace`. Un corte deja como mucho un temporal `…<job_id>.tmp` que el siguiente intento sobrescribe.

## Uso

```sh
uv run python -m cad_worker serve   # consume la cola en bucle
uv run python -m cad_worker once    # procesa como máximo un trabajo
```

Variables (ver `.env.example`): `DATABASE_URL` (conexión con privilegios de `service_role`; nunca al navegador), `CAD_ARTIFACT_DIR`, `CAD_IMPORT_DIR`, `CADCRAFT_CLI` (opcional), `CAD_JOB_LEASE_SECONDS` (60 por defecto), `CAD_JOB_HEARTBEAT_SECONDS` (10 por defecto).

`CAD_WORKER_CRASH_AT=claimed|artifact_published|before_complete` mata el proceso con SIGKILL en ese punto. Es inyección de fallos para pruebas; sin la variable no hace nada.

## Pruebas

```sh
uv run pytest services/cad-worker                              # sin base: se omiten las pruebas de cola
ARQUIAGENT_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres \
  uv run pytest services/cad-worker                            # con PostgreSQL 17
```

`ARQUIAGENT_TEST_DATABASE_URL` debe apuntar a un servidor con permiso `CREATE DATABASE`. Cada prueba crea una base temporal, aplica `supabase/tests/fixtures/supabase-stub.sql` y las migraciones, y la borra al terminar. Nunca apunte a un proyecto real.

Las pruebas de corte (`test_consumer.py`) lanzan procesos hijos reales y los matan con SIGKILL en cada punto de corte; luego comprueban que el trabajo queda `done` una sola vez, con un solo artefacto cuyo sha256 coincide.

## Leer un plano de CAD (D59, `src/cad_worker/plan_import/`)

`python -I -m cad_worker.plan_import < pedido.json > respuesta.json` lee un PDF vectorial, DXF, DWG, DWFx o SVG y devuelve la escala, las operaciones del plano y el dibujo original para la vista previa. Lo llama `apps/web`. El pedido y la respuesta están en [`CONTRATO.md`](src/cad_worker/plan_import/CONTRATO.md). Corre en el mismo subproceso acotado de `pdf_import`.

- **Escala:** la que hace calzar más cotas escritas con lo dibujado. Le gana a la escala impresa en la lámina, porque un PDF pudo salir en otro tamaño. Sin cotas ni escala, `needs_scale`: hay que dar una medida.
- **Muros:** dos líneas paralelas, con el espesor que más se repite. Se sacan antes los achurados, las baldosas, los ejes y las cotas.
- **Lo dudoso** sale con `sure: "assumed"` y su motivo; nada se inventa en silencio.
- **Pruebas:** `tests/test_plan_import.py` compara contra planos inventados con su verdad al lado (`tests/cad_samples/`), en los cinco formatos. Prueban la lógica; la precisión se mide con planos de verdad.
- **DWG** (`dwg_source.py`): `ezdwg` lo pasa a DXF y las cotas se rehacen desde el original, porque el conversor las deja como bloques. **DWFx y SVG** (`xml_source.py`): se leen directo. **DWF**: lo convierte el navegador y llega como PDF. **HEIC y TIFF** (`photo.py`): solo se pasan a JPEG.
- Qué archivos se aceptan, con sus límites y licencias: `docs/partes/importar-planos.md`.
- **Todavía no:** equipos de más de 5 m, muros curvos y textos convertidos en líneas.

## Importación de PDF (W31, `src/cad_worker/pdf_import/`)

- Entrada: `kind: "pdf"`, `page` (índice, 0 por defecto) y `calibration` opcional `{ "p1": [x, y], "p2": [x, y], "distance_mm": n }`. Los puntos van en **puntos PDF con Y hacia abajo** (origen arriba-izquierda), la misma convención que el fondo que ve el arquitecto y que `plan-core` (D31).
- Lectura (`extract.py`): **pdfplumber 0.11.11** (MIT) para líneas, rectángulos, curvas (arcos de puerta) y palabras; **pypdfium2 5.15.2** (BSD-3 / Apache-2.0) para rasterizar escaneos a 150 dpi (D30). CADCraft no se usa para PDF.
- Escala (`scale.py`): consenso de cotas (al menos 3 cotas y 60 % a ±2 % de la mediana) o calibración de dos puntos. Formatos: `900 mm`, `120 cm`, `2,5 m`. Sin unidad, `1.250` y `1250` son mm; `1,25` y `1.25` son metros (heurística; los casos ambiguos quedan en el informe).
- Geometría (`geometry.py`): muro = par de líneas casi paralelas de 80 a 400 mm con solape ≥ 300 mm; tramos colineales con hueco ≤ 2000 mm se fusionan; hueco de 600 a 2000 mm = vano; hueco > 2000 mm parte el muro; recintos = huecos cerrados entre ejes engrosados.
- Tramas: una línea con pareja a cada lado, a la misma distancia (±5 %) y en el mismo tramo, es parte de un achurado, una trama de piso o un eje dibujado dentro del muro. No se usa como cara de muro y se avisa en `read_notes`.
- Rendimiento: los pares se buscan ordenados por offset dentro de cada grupo de ángulo y se generan de a uno; solo se mide el espesor de líneas a menos de 400 mm. Lo mismo al fusionar tramos. 12 000 trazos horizontales y verticales tardan unos 2 s (antes, 80 s y 2,6 GB). Las pruebas comparan la poda con todos los pares posibles.
- Puerta (`propose.py`, `_door_arc`): `door` si hay un trozo de arco (Bézier `c`, `v` o `y`) dentro del hueco, medido en el marco del muro; si no, `pass` (a confirmar).
- Mueble con forma de muro (`split_furniture`): grueso (≥ 250 mm), corto (≤ 2500 mm) y sin ningún extremo apoyado en otro muro → no se propone como muro; se cuenta en `stats.furniture_suspect`.
- PDF escaneado (sin trazos, con imagen): fondo PNG a 150 dpi y pedido de calibración. Sin muros automáticos. `underlay.width_px` y `height_px` son los del PNG entregado (PDFium redondea cada lado hacia arriba).
- Recintos: salida aparte (`rooms`), **no son operaciones** (D33). `ops-schema` no tiene `room.add`; entra cuando lo necesite el levantamiento (W20).

### Ejecución aislada (`sandbox.py`, `bootstrap.py`, `child.py`; D30, D35)

El worker nunca analiza el PDF en su propio proceso: `import_pdf_sandboxed` lanza `python -I bootstrap.py <bytes> child.py` y le pasa la petición por stdin.

- **Tiempo:** 120 s. Al cumplirse se mata el grupo de procesos con SIGKILL.
- **Memoria:** 1536 MiB. En Linux, `RLIMIT_AS` (blando y duro) hace fallar la reserva. En todas las plataformas, un vigía revisa el pico de memoria cada 50 ms y al terminar. En Linux mide `VmHWM`, porque `ru_maxrss` se hereda del proceso que lanza al hijo. En macOS mide `phys_footprint` (`proc_pid_rusage`): la memoria propia del proceso, comprimida incluida. La residente (`ru_maxrss`) no sirve allí: el compresor la baja, y un PDF sintético de 526 KiB llevó al hijo a 2,6 GB de `phys_footprint` con unos 639 MiB residentes sin que el vigía anterior lo cortara. macOS no aplica `RLIMIT_AS`, así que allí el vigía es el límite real (hoy los workers corren en el Mac, D46). Si se supera, el hijo sale con código 3 y su salida se descarta; si el vigía deja de poder medir, también (falla cerrado). No se usa `preexec_fn` porque no es seguro con los hilos del worker.
- **CPU:** `RLIMIT_CPU` = tiempo de reloj + 10 s (SIGXCPU, y SIGKILL 5 s después). Lo aplica el núcleo aunque el worker muera y nadie corte al hijo. Sin volcados de memoria (`RLIMIT_CORE` = 0).
- **Entorno mínimo:** el hijo no hereda variables del worker (`DATABASE_URL`, claves); solo `PATH` por defecto y un hilo para BLAS/OpenMP. `-I` ignora `PYTHON*` y no agrega el directorio actual a `sys.path`.
- **Salida acotada:** el worker lee la respuesta del hijo con un tope de 128 MiB (documento más el PNG del fondo en base64); si se pasa, mata al hijo y rechaza el PDF. De stderr guarda solo los últimos 64 KiB. `communicate()` lo guardaría todo en la memoria del worker: 300 MB de stderr lo llevaron a 1 GB. Además, el hijo apaga `logging`, porque pdfminer escribe un aviso por cada operador mal formado (200 000 operadores, 1,5 KB comprimidos, dan 12 MB de avisos).
- **No aísla contra ejecución de código:** el hijo corre con el mismo usuario y ve los mismos archivos que el worker. Acota tiempo, memoria y salida, aísla las caídas y no hereda secretos por el entorno, pero una falla explotable en PDFium o pdfminer tendría los permisos del worker. Endurecerlo (usuario aparte, sin red, contenedor) queda para el despliegue (W16).
- **Antes de lanzar el hijo** (sin gastar un proceso): archivo de más de **50 MB** o sin cabecera `%PDF-` en los primeros 1024 bytes (D35: solo se importan tipos permitidos).
- **Dentro del hijo:** más de **200 000 entidades** en la página (trazos, rectángulos, curvas y palabras), más de 500 páginas, PDF ilegible, página inexistente, o escaneo de más de 80 MP a 150 dpi (un A0 son ~35 MP).
- Todo rechazo llega al manejador como `ValueError` con el motivo y el trabajo queda `failed` sin reintento (`NonRetryableError`). Un fallo al lanzar el proceso (`OSError`) sí se reintenta.

### Coordenadas (D31)

- `plan-core` usa mm con **Y hacia abajo**, como el SVG y la pantalla. El PDF guarda Y hacia arriba; pdfplumber ya entrega `pts`, `path`, `top` y `bottom` con Y invertida, y `extract.py` solo usa esos campos.
- Las líneas se leen de `pts`, en el orden en que se dibujaron. La caja `x0, y0, x1, y1` de pdfplumber ordena las coordenadas: pierde el sentido del trazo y espeja las diagonales que bajan hacia la derecha.
- Pruebas de orientación: `test_l_shape_keeps_plan_orientation_with_y_down` (forma en L asimétrica), `test_read_page_keeps_line_direction_with_y_down` y `test_diagonal_wall_is_not_mirrored`.
- Salida (`ops`, `rooms`): mm con la misma orientación que `plan-core`. Escala `mm/pt = N · 25,4/72` para una impresión 1:N.
- Supuesto: la MediaBox empieza en (0, 0). Si no, la página avisa en `read_notes`. Las páginas con `/Rotate` no se corrigen.

## Contrato del JSON de propuesta (v1)

`contract_version: 1`. Campos: `source`, `page`, `mode` (`vector` | `scan`), `scale` (o `null`), `ops`, `rooms` (fuera de `ops`), `underlay` (solo escaneados), `stats`, `read_notes`, `needs`. El test `tests/contract/kitchen_proposal.v1.json` fija la forma: cambiarla exige versión nueva. En `stats`, `segments_in_walls` y `segments_unpaired` cuentan solo trazos de 150 mm o más, los que entran en la búsqueda de muros. Muros y vanos fuera de los límites de `ops-schema` no se proponen y quedan en `read_notes`.

El contrato de las operaciones vive en el repo (`packages/ops-schema`, D42). `tests/test_contract_ops.py` valida cada op con el modelo Pydantic de `arquiagent_ops`, la aplica con el puente CLI de `plan-core` (`apply`, D38) y valida el documento resultante (`validate`). El puente está documentado en `packages/plan-core/README.md` ("Puente CLI"). Requiere Node ≥ 22.6 y `pnpm install`. Fuera de CI se omite con motivo; en CI (`CI=true`) la omisión **falla**.

## Pruebas de W31

- `tests/pdf_fixtures.py` escribe PDF **sintéticos** con verdad conocida (D32): un escritor mínimo sin dependencias, con Y hacia arriba como el estándar. Son datos de prueba de lógica, no de precisión sobre planos de clientes. La meta de 80 % de muros se mide con el primer proyecto real del arquitecto (D32).
- `tests/test_pdf_sandbox.py`: tiempo, memoria (en todas las plataformas; en macOS, `phys_footprint` y no la residente), CPU aunque no haya worker, entorno sin secretos, tamaño y tipo antes de lanzar el subproceso, tope de respuesta, stderr acotado, avisos de pdfminer apagados y mensajes de error. `test_bootstrap_applies_the_memory_limit` comprueba `RLIMIT_AS` y solo corre en Linux (CI).

## Limitaciones

- **DXF**: escrito por ezdxf, no por CADCraft (D28). CADCraft v0.21.0 pierde el XDATA con el ID estable (`spikes/s1-cadcraft/INFORME.md`, 2.2); queda solo para importar DWG.
- **DWG de salida**: fuera del MVP (D29). CADCraft solo convierte DWG de entrada, y esa conversión no está verificada de forma independiente (ezdxf no lee DWG).
- **PDF de salida por la cola**: se rechaza con un mensaje claro. El PDF sale por `plan_sheet.py` (arriba).
- **DXF por la cola (`dxf_export.py`)**: no invierte Y, el archivo sale espejado (`docs/RIESGOS.md` R-4). Solo lo usan las pantallas en pausa.
- **Calcos**: no se exportan como entidades; los calcos son referencia. Las cotas y textos del DXF importado quedan en `read_notes`.
- **Almacenamiento**: los artefactos se guardan en disco local (`CAD_ARTIFACT_DIR`). La subida a Supabase Storage queda para la fase de entrega.
- **Muros cortos aislados (D33, limitación aceptada)**: un muro grueso (≥ 250 mm), aislado (ningún extremo toca otro muro) y de hasta 2,5 m cae en la regla de muebles y no se propone. Se cuenta en `stats.furniture_suspect`, no se pierde en silencio, y el arquitecto lo agrega al revisar la propuesta. Un tabique aislado de 150 mm sí se propone.
- **PDF (W31)**: las pruebas usan PDF sintéticos (D32). Los recintos no son operaciones. No se leen cotas en pies y pulgadas ni textos en otras escalas. No hay detección de puertas sin arco ni de ventanas. Las curvas con tramos rectos y Bézier en el mismo trazo cuentan solo como arco.
- **Tramas**: tres líneas paralelas a igual distancia se leen como trama. Si las exteriores quedan a 400 mm o menos sale un solo muro entre ellas; si quedan más lejos (por ejemplo, dos muros de 250 mm que comparten una cara), no sale ninguno y queda el aviso en `read_notes`.
- **Memoria en macOS**: el único límite es el vigía, que mide `phys_footprint` cada 50 ms. Entre dos mediciones el hijo puede pasar el tope en lo que alcance a reservar en ese intervalo; no hay un tope del núcleo como `RLIMIT_AS` en Linux.

## Leer el 3D de un equipo (`src/cad_worker/equipment/`)

`python -I -m cad_worker.equipment < pedido.json > respuesta.json` recibe `{"path": …}` de un DWG y devuelve sus caras como triángulos y sus sólidos ACIS como STEP, todo en milímetros. `packages/model-convert` lo pasa a GLB. Si no puede, sale con 2 y dice por qué: `flat` (es un dibujo plano), `too_heavy` o `damaged`. Detalle en [`docs/catalogo/dwg-3d.md`](../../docs/catalogo/dwg-3d.md).
