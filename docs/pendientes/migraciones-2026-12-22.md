# Migraciones del 2026-12-22

| Archivo para pegar | Qué trae | Estado |
|---|---|---|
| `supabase/paquete/aplicar.sql` | seis migraciones: Levanta, librería, arreglos y correcciones | **aplicado el 2026-12-22** |
| `supabase/paquete/papelera-aplicar.sql` | la papelera de planos | **aplicado el 2026-12-22** |
| `supabase/paquete/cotizacion-aplicar.sql` | precios de la cotización | **pendiente**; va antes que las etiquetas |
| `supabase/paquete/etiquetas-aplicar.sql` | etiquetas de la librería y componentes propios | **pendiente**; ver `docs/partes/libreria-etiquetas.md` |
| `supabase/paquete/etapa-0-aplicar.sql` | cotización, etiquetas y originales DWFx y SVG, todo junto | **pendiente; es el que se pega**. Reemplaza a los dos de arriba y se puede pegar dos veces |
| `supabase/paquete/proveedores-aplicar.sql` | cuentas de los portales de proveedores, con la clave cifrada | **pendiente**; se pega después de `etapa-0-aplicar.sql` y se puede pegar dos veces |
| `supabase/paquete/proyectos-aplicar.sql` | proyectos que juntan planos y guardan documentos (2026-12-26) | **pendiente; no se pega sin respaldo ni el sí de Amaru**. Va después de `proveedores-aplicar.sql` y se puede pegar dos veces. Se deshace con `proyectos-deshacer.sql` |

El primero se comprobó en la base real, solo leyendo:

- Columnas, restricciones, índices, funciones, disparadores y reglas de acceso son idénticos a los de la base local con las mismas 15 migraciones. En permisos de tablas la única diferencia es la que Supabase le da a su clave de servidor (`service_role`), igual que antes.
- Siguen los 28 planos, 75 versiones, 3 membresías y 27 archivos. Las tablas nuevas están vacías.
- Sin iniciar sesión, la API rechaza `project`, `catalog_item`, `library_search`, `source_allowlist`, `correction` y `proposal_costs`. `levanta` no está visible en la API.
- Desapareció el aviso crítico de `private.agent_org_binding`. En su lugar queda uno informativo, "RLS sin políticas", que es lo buscado: nadie entra a esa tabla por la API.

## Cómo se aplicó la papelera

La aplicó Amaru el 2026-12-22. Comprobado en la base real, solo leyendo: están las dos columnas y el disparador `project_stamp_trash`.

1. Abrir el [SQL Editor de Supabase](https://supabase.com/dashboard/project/ztvwvijaqzzyhrrwiyaj/sql/new).
2. Pegar entero `supabase/paquete/papelera-aplicar.sql` y tocar **Run**, una sola vez.
3. Tiene que responder `LISTO: 16 migraciones aplicadas`.

Es todo o nada: si aparece un error, la base queda como estaba. Si dice `lock timeout`, alguien estaba usando la app: esperar un minuto y repetir. Pegarlo dos veces no hace nada.

Hasta que la app nueva esté puesta no se nota ningún cambio. Al revés no funciona: **la app con papelera no carga la lista de planos si esta migración no está aplicada.**

## Qué trae

| Archivo | Qué agrega |
|---|---|
| `20261222100000_levanta_schema` | piezas medidas con Levanta y sus versiones, con las mismas cuentas |
| `20261222100100_levanta_plan_link` | pasar una pieza a un plano nuevo de ArquiAgent |
| `20261222100200_levanta_storage` | carpeta privada para fotos y escaneos de Levanta |
| `20261222110000_library` | librería de productos, lista de empresas del arquitecto y búsquedas |
| `20261222120000_library_fixes` | arreglos de este análisis |
| `20261222130000_correction` | lo que se le pidió a la IA, qué entendió y cómo terminó |
| `20261222140000_project_trash` (archivo aparte) | papelera de planos |

## Cómo quedó resuelto cada problema

| Problema | Solución |
|---|---|
| Aplicar la librería antes que Levanta bloqueaba después a Levanta | Van las seis juntas y en orden |
| Mezclar Levanta en `main` la aplicaba sin aviso | Se aplica primero y se mezcla después |
| El mismo archivo cambiado en dos ramas (`supabase/migrations/README.md`) | Resuelto en `analisis-migraciones`, que ya incluye `libreria-equipos` hasta `0c3023a` |
| No se podía borrar la cuenta de quien creó un producto confirmado | El producto queda, sin autor. Lo demás de un producto confirmado sigue fijo |
| Con el permiso nuevo, el arquitecto podía inventar una licencia y aprobar una escena con ella | Solo las tres de la lista: `CC0`, `CC-BY-4.0`, `manufacturer` |
| Un agente podía crear un producto a nombre de una persona | Lo que crea un agente queda sin autor |
| Dos reglas de la librería no revisaban lo que ya estaba | Validadas |
| Aviso crítico de Supabase por `private.agent_org_binding` | RLS activado |
| Las correcciones solo viven en archivos de un computador | Tabla `correction`: solo la organización las ve, vencen al año y no muestran costos |
| "Salir" cerraba la sesión en todos los equipos | Ya estaba arreglado en `redesign-ui`; llega con esa rama |
| El MCP de Supabase podía escribir | `--read-only` agregado el 2026-12-22. Vale para las sesiones que se abran desde ahora |

Decidido por Amaru el 2026-12-22: MCP en solo lectura; no se copian los planos de la demo; el arquitecto maneja los sitios del buscador (D56).

## Papelera: cómo se usa desde la app

Con la sesión de la persona, sobre `project`. No hay función ni ruta nueva en la base.

| Qué | Cómo |
|---|---|
| Mandar a la papelera | `.update({ trashed_at: new Date().toISOString() }).eq("id", id).eq("org_id", orgId).select("id")` |
| Recuperar | lo mismo, con `trashed_at: null` |
| Lista de planos | agregar `.is("trashed_at", null)` |
| Papelera | `.not("trashed_at", "is", null).order("trashed_at", { ascending: false })` |

- La base pone la fecha y la persona (`trashed_by`) reales; el valor que mande la app no importa. Escribir `trashed_by` da error `42501`.
- Pueden `architect`, `operator` y `admin`. A quien solo mira, o es de otra organización, la base le responde **cero filas y ningún error**: la app tiene que revisar que volvió una fila.
- Mandarlo dos veces conserva la primera fecha y la primera persona. Recuperar algo que no estaba en la papelera no hace nada.
- **La base no esconde el plano.** Abrirlo, exportarlo o seguir corrigiéndolo con su dirección sigue funcionando si la app no lo impide.
- `levanta.import_plan` devuelve el plano que ya creó aunque esté en la papelera. Lo tiene que decir la app de Levanta cuando exista.

## Orden de las que vengan

`20261222140000` es la papelera. La de cuentas de proveedores (librería) va desde `20261222150000`, en su propio paquete, después de la papelera. `20261222160000` es la cotización y `20261222170000` son las etiquetas de la librería: si se aplican primero, la de cuentas necesita una fecha posterior.

## Lo que falta

1. **Protección de claves filtradas** (aviso de Supabase, opcional): rechaza contraseñas que ya aparecieron en filtraciones. Se activa en el panel, en la configuración de contraseñas; puede pedir plan pago. El registro público ya está cerrado (comprobado el 2026-12-22).
2. **Antes de publicar la app nueva:** guardar un producto de prueba como arquitecto. Es la primera vez que las reglas nuevas pasan por la API y el Storage de verdad.
3. **Que la app use `correction`.** Hoy sigue guardando en archivos: falta la versión de `CorrectionStore` sobre la tabla. Tiene que pedir las columnas por nombre, sin `cost`, y dejar que la base ponga autor y hora.
4. **Cuando exista la app de Levanta:** agregar `levanta` en Settings > API > Exposed schemas, siempre después de aplicar. No usar `supabase config push`.

**Una migración aplicada no se edita más.** Cualquier cambio va en un archivo nuevo, con fecha posterior.

## Para volver atrás

`supabase/paquete/deshacer.sql`, con los pasos previos en su encabezado. Se niega a correr si ya hay productos, búsquedas, correcciones o levantamientos.

La papelera se deshace primero, con `supabase/paquete/papelera-deshacer.sql`, y antes hay que volver a la app sin papelera. No borra planos: los que estaban ahí vuelven a la lista. `deshacer.sql` se niega mientras la papelera esté puesta.

## Cómo se probó

En un Postgres local, nunca en la base real:

- 319 pruebas en verde. Se quitaron 10 protecciones del paquete y 13 de la papelera, una por una, y cada vez falló alguna prueba.
- La papelera, con su propio ensayo: aplicar, repetir, con la app ocupada, sin el paquete anterior, deshacer (la base queda idéntica) y aplicar de nuevo. De lo que ya existía solo cambia la regla que limita al arquitecto.
- El paquete, con el mismo tipo de usuario que usa Supabase: se aplica entero; se niega si se repite o si la base es otra; con la app ocupada no deja nada a medias; al deshacer, la base queda idéntica.
- El CLI de Supabase deja la misma base que el paquete, y después no encuentra nada pendiente.
- Una revisión de seguridad independiente del paquete no encontró fallas críticas ni altas, ni forma de cruzar organizaciones. Otra, de la papelera, leyó el código y no encontró fallas; sus mejoras menores están incorporadas.
- En la base real, solo leyendo: está en la migración esperada y `postgres` tiene los permisos que el paquete necesita.

Repetir: `node supabase/scripts/check-package.ts --cli`. Si cambia una migración pendiente, regenerar antes con `node supabase/scripts/build-package.ts`.

## Conocido y aceptado

- **Supabase marca seis vistas como "Security Definer View"** (`proposal_costs`, `agent_task_costs`, `render_job_costs`, `render_batch_costs`, `job_details`, `agent_task_details`). Es a propósito desde W09: cada una filtra por rol, porque la persona no puede leer la tabla de atrás. Ver `supabase/README.md`.
- **Un plano con versiones no se puede borrar para siempre** (R-3), solo mandar a la papelera, y por eso tampoco la cuenta de quien lo hizo. A quien se va se le quita la membresía. Cambiarlo es una decisión de Amaru: borrar un plano sería para siempre.
- **Una escena se puede aprobar con archivos provisionales.** Así era antes. El bloqueo corresponde a la entrega (`CONTEXT.md`), que todavía no existe.
- **Fotos de una pieza borrada en Levanta:** quedan hasta que la app las borre. Hay que resolverlo al escribir esa app.
- **Una cuenta sin organización que ya conozca dos códigos internos** puede saber si un plano es de cierta organización, por el mensaje de error. Pasa desde W09 en otras tablas y no muestra ningún dato.
