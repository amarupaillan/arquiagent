# services/cad-worker

Python. Consume la cola de trabajos (tabla `job`, W09) y entrega artefactos de CAD:

| Trabajo | Qué hace | Estado |
|---|---|---|
| `cad.export` con `format: "dxf"` | Plano (`revision.doc`) → DXF R2018 con ezdxf. Cada entidad lleva su ID estable en XDATA (`ARQUIAGENT`). Antes de publicar, ezdxf relee el archivo y lo compara con el modelo | Disponible |
| `cad.export` con `dwg` o `pdf` | — | **No disponible** (ver "Limitaciones") |
| `cad.import` con `kind: "dxf"` | DXF → calco vectorial SVG por capas. Lo que no se lee queda en `read_notes` | Disponible |
| `cad.import` con `kind: "dwg"` | DWG → DXF con `cadcraft-cli convert` (CADCraft v0.21.0, sha256 fijado) → calco | Requiere `CADCRAFT_CLI` |
| `cad.import` con `kind: "pdf"` | — | **No disponible** |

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

## Limitaciones (decisiones pendientes)

- **DXF**: escrito por ezdxf, no por CADCraft. CADCraft v0.21.0 pierde el XDATA con el ID estable (`spikes/s1-cadcraft/INFORME.md`, 2.2). Decisión sobre el rol de CADCraft: pendiente.
- **DWG de salida**: no hay vía de escritura verificada. CADCraft solo se usa para convertir DWG de entrada, y esa conversión no está verificada de forma independiente (ezdxf no lee DWG).
- **PDF de salida**: no hay vía autorizada. Se rechaza con mensaje claro, no se simula.
- **PDF de entrada**: no hay vía verificada con CADCraft.
- **Calcos**: no se exportan como entidades; los calcos son referencia. Las cotas y textos del DXF importado quedan en `read_notes`.
- **Almacenamiento**: los artefactos se guardan en disco local (`CAD_ARTIFACT_DIR`). La subida a Supabase Storage queda para la fase de entrega.
