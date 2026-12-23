# F · Base de datos de Levanta v2

Rama `levanta-v2-base-de-datos`. Área: `supabase/**`. Una migración nueva, `20261222160000_levanta_scan.sql`: después de `20261222150000`, que está reservada para otra parte. **Se escribe y se prueba en local; no se aplica.** Mira `20261222100000_levanta_schema.sql` y sigue sus reglas: solo agrega, permisos por columna, mensajes sin filtrar si algo existe.

## Qué guarda

| Tabla | Contenido |
|---|---|
| `levanta.scan` | un escaneo de una pieza: estado (`uploading`, `queued`, `running`, `ready`, `failed`), cantidad de fotos, geometría sin escala, motor, código de error, trabajo |
| `levanta.scale_version` | cada versión de la escala, inmutable: número, referencias usadas, mm por unidad, error relativo, si es provisional |
| `levanta.scan_model` | lo que armó Opus para una geometría, con su clave de caché, modelo y costo: no se paga dos veces |
| `levanta.item` | equipo o instalación visto: bulto, nombre, marca, modelo, confirmado por quién, producto de la librería si una persona lo confirmó |

## Criterios

- **AC-F1** Otra organización no lee, no crea ni cambia nada en ninguna tabla ni función, y el mensaje no le dice si la pieza existe. `viewer` lee y no escribe. Una prueba por tabla y por función.
- **AC-F2** `levanta.request_scan(p_scan uuid)`: `architect` y `admin` piden reconstruir un escaneo suyo. Crea un trabajo `scan.reconstruct` en `job` con `{org_id, survey_id, scan_id}`. Pedirlo dos veces, también a la vez, da un solo trabajo. No abre ninguna otra forma de crear trabajos.
- **AC-F3** `levanta.start_scan` y `levanta.finish_scan` solo las llama el worker, con el mismo rol que ya usa `cad-worker` (averígualo). Una persona no puede escribir la geometría ni marcar un escaneo como listo.
- **AC-F4** La geometría y lo armado tienen tope de tamaño y no se cambian una vez guardados. Una versión de escala entra solo con el número que sigue, como `survey_version`.
- **AC-F5** El producto de la librería de un `item` es de la misma organización, y solo se pone junto con la confirmación de una persona.
- **AC-F6** Borrar la pieza borra sus escaneos, versiones, modelos e items, y deja sin efecto un trabajo en cola.
- **AC-F7** El bucket `levanta` acepta también GLB, para el modelo. Una persona sube solo lo que ya podía.
- **AC-F8** Los cambios son compatibles con datos existentes, hay un archivo para deshacerla que se niega a correr si hay datos (mira cómo lo hizo la rama `analisis-migraciones`), y los tipos de `apps/web/lib/database.types.ts` quedan al día si el repo los genera.

Prohibido conectarse a la base de Supabase, ni para leer: solo la base local de las pruebas.
