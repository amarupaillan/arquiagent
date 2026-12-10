# services/cad-worker

Python. Consume la cola de trabajos (tabla `job`, W09) y entrega artefactos de CAD:

| Trabajo | Qué hace | Estado |
|---|---|---|
| `cad.export` con `format: "dxf"` | Plano (`revision.doc`) → DXF R2018 con ezdxf. Cada entidad lleva su ID estable en XDATA (`ARQUIAGENT`). Antes de publicar, ezdxf relee el archivo y lo compara con el modelo | Disponible |
| `cad.export` con `dwg` o `pdf` | — | **No disponible** (ver "Limitaciones") |
| `cad.import` con `kind: "dxf"` | DXF → calco vectorial SVG por capas. Lo que no se lee queda en `read_notes` | Disponible |
| `cad.import` con `kind: "dwg"` | DWG → DXF con `cadcraft-cli convert` (CADCraft v0.21.0, sha256 fijado) → calco | Requiere `CADCRAFT_CLI` |
| `cad.import` con `kind: "pdf"` (W31) | PDF vectorial → propuesta JSON (`ops` de `wall.add` / `opening.add`, recintos aparte) con escala deducida de cotas o calibrada. PDF escaneado → fondo PNG + calibración | Disponible, **sin medir sobre planos reales** (ver "Limitaciones") |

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

## Importación de PDF (W31, `src/cad_worker/pdf_import/`)

- `kind: "pdf"`, opcional `page` (índice, 0 por defecto) y `calibration` `{ "p1": [x, y], "p2": [x, y], "distance_mm": n }` en **puntos PDF** (1 pt = 1/72 in).
- `extract.py` (PyMuPDF): líneas (`l`, bordes de `re`/`qu`), arcos (`c`, para detectar la apertura de puertas) y textos. Sin trazos vectoriales pero con imagen = escaneo.
- `scale.py`: escala por consenso de cotas. Cada texto numérico se empareja con la línea paralela más cercana; razón mm/pt; se acepta si ≥3 cotas y ≥60 % están a ±2 % de la mediana. Texto de cota: `900 mm`, `120 cm`, `2,5 m`; sin unidad, `1.250` y `1250` son mm y `1,25` o `1.25` son metros (heurística).
- `geometry.py`: muro = par de líneas casi paralelas a 80–400 mm con solape ≥300 mm; tramos colineales con hueco ≤2000 mm se fusionan; hueco de 600–2000 mm = vano; hueco >2000 mm parte el muro; recintos = huecos cerrados entre ejes engrosados.
- Puerta (`propose.py`, `_door_arc`): `door` si hay un trozo de arco dentro del hueco en el marco del muro (a lo largo: hueco ±300 mm; a los lados: hasta ancho+300 mm). El radio de la hoja ≈ ancho del hueco. Sin arco, `pass`.
- Mueble con forma de muro (`split_furniture`): grueso (≥250 mm), corto (≤2500 mm) y con **ningún** extremo a ≤150 mm + mitad del espesor de otro muro. No se propone como muro; se cuenta en `stats.furniture_suspect`. Un muro de 150 mm aislado sí se conserva. Un muro grueso unido a otro también.
- Salida: JSON (`ops`, `rooms`, `stats`, `needs`, `read_notes`) y, en escaneados, `underlay` PNG a 150 dpi. Errores de PDF ilegible = fallo sin reintento.

## Coordenadas

- Entrada: puntos PDF tal como los da PyMuPDF (origen arriba-izquierda, y hacia abajo, 1 pt = 1/72 in).
- Salida (`ops`, `rooms`): mm reales con el mismo sentido de ejes que el PDF (sin voltear eje Y). Escala `mm/pt = N · 25,4/72` para una impresión 1:N.
- Calibración: `p1`, `p2` en puntos PDF y `distance_mm`. Para escaneados, el cliente convierte píxeles a puntos (píxel × 72 / 150 con el DPI de `underlay`).
- **Pendiente:** confirmar que el sentido del eje Y coincide con `plan-core` (`render` y el DXF de exportación). No verificado.

## Contrato del JSON de propuesta (v1)

`contract_version: 1`. Campos: `source`, `page`, `mode` (`vector` | `scan`), `scale` (o `null`), `ops`, `rooms` (fuera de `ops`), `underlay` (solo escaneados), `stats`, `read_notes`, `needs`. El test `tests/contract/kitchen_proposal.v1.json` fija la forma. Cambiar la forma exige versión nueva. `ops` se ajusta a `packages/ops-schema` (ver límites en `propose.py`); `tests/test_contract_ops.py` valida cada op con el modelo Pydantic de `arquiagent_ops` y aplica la propuesta sobre `plan-core` con `tests/contract/apply_ops.mts` (proceso Node aparte, con control negativo; código de salida 1 si `apply` falla o si una op no valida; en ambos casos stdout trae JSON con `ok: false`). Requiere Node ≥ 22.6 y `pnpm install`: fuera de CI se omite con motivo; en CI (`CI=true`) la omisión **falla**. El job Python de `ci.yml` instala Node y pnpm con los mismos pins del job Node. No cambia el contrato ni decide el eje Y.

## Limitaciones (decisiones pendientes)


- **DXF**: escrito por ezdxf, no por CADCraft. CADCraft v0.21.0 pierde el XDATA con el ID estable (`spikes/s1-cadcraft/INFORME.md`, 2.2). Decisión sobre el rol de CADCraft: pendiente.
- **DWG de salida**: no hay vía de escritura verificada. CADCraft solo se usa para convertir DWG de entrada, y esa conversión no está verificada de forma independiente (ezdxf no lee DWG).
- **PDF de salida**: no hay vía autorizada. Se rechaza con mensaje claro, no se simula.
- **PDF de entrada**: no hay vía verificada con CADCraft.
- **Calcos**: no se exportan como entidades; los calcos son referencia. Las cotas y textos del DXF importado quedan en `read_notes`.
- **Almacenamiento**: los artefactos se guardan en disco local (`CAD_ARTIFACT_DIR`). La subida a Supabase Storage queda para la fase de entrega.
- **PDF (W31)**: PyMuPDF es AGPL-3.0 o licencia comercial de Artifex; no está en la tabla de componentes de `CONTEXT.md`. Decisión pendiente (ver PR de W31).
- **PDF (W31)**: las pruebas usan PDF sintéticos. Ningún plano real medido (0/3), así que el umbral del 80 % no está comprobado.
- **PDF (W31)**: no se leen cotas en pies y pulgadas, ni textos en otras escalas; no hay detección de puertas sin arco ni de ventanas; los recintos no son operaciones (`plan-core` no tiene `room.add`).
