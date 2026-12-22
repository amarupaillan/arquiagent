# Migraciones del 2026-12-22: paquete listo para aplicar

**Todavía no se aplicó nada en la base real.** Lo aplica Amaru, o un agente cuando él lo diga.

## Para aplicar

1. Abrir el [SQL Editor de Supabase](https://supabase.com/dashboard/project/ztvwvijaqzzyhrrwiyaj/sql/new).
2. Pegar entero `supabase/paquete/aplicar.sql` y tocar **Run**, una sola vez.
3. Tiene que responder `LISTO: 15 migraciones aplicadas`.

Es todo o nada: si aparece un error, la base queda como estaba. Si dice `lock timeout`, alguien estaba usando la app: esperar un minuto y repetir. Pegarlo dos veces no hace nada.

La app que se usa hoy sigue funcionando igual: el paquete solo agrega. No hace falta respaldar planos, porque no los toca y los 28 que hay son de prueba.

## Qué trae

| Archivo | Qué agrega |
|---|---|
| `20261222100000_levanta_schema` | piezas medidas con Levanta y sus versiones, con las mismas cuentas |
| `20261222100100_levanta_plan_link` | pasar una pieza a un plano nuevo de ArquiAgent |
| `20261222100200_levanta_storage` | carpeta privada para fotos y escaneos de Levanta |
| `20261222110000_library` | librería de productos, lista de empresas del arquitecto y búsquedas |
| `20261222120000_library_fixes` | arreglos de este análisis |
| `20261222130000_correction` | lo que se le pidió a la IA, qué entendió y cómo terminó |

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

## Lo que falta

1. **Cerrar el registro público.** No se puede con una migración. [Panel](https://supabase.com/dashboard/project/ztvwvijaqzzyhrrwiyaj/auth/providers), apagar "Allow new users to sign up".
2. **Después de aplicar**, y antes de publicar la app nueva: revisar los avisos de seguridad de Supabase y guardar un producto de prueba como arquitecto. Es la primera vez que las reglas nuevas pasan por la API y el Storage de verdad.
3. **Que la app use `correction`.** Hoy sigue guardando en archivos: falta la versión de `CorrectionStore` sobre la tabla. Tiene que pedir las columnas por nombre, sin `cost`, y dejar que la base ponga autor y hora.
4. **Cuando exista la app de Levanta:** agregar `levanta` en Settings > API > Exposed schemas, siempre después de aplicar. No usar `supabase config push`.

**Una migración aplicada no se edita más.** Cualquier cambio va en un archivo nuevo, con fecha posterior.

## Para volver atrás

`supabase/paquete/deshacer.sql`, con los pasos previos en su encabezado. Se niega a correr si ya hay productos, búsquedas, correcciones o levantamientos.

## Cómo se probó

En un Postgres local, nunca en la base real:

- 298 pruebas en verde. Se quitaron 10 protecciones, una por una, y cada vez falló alguna prueba.
- El paquete, con el mismo tipo de usuario que usa Supabase: se aplica entero; se niega si se repite o si la base es otra; con la app ocupada no deja nada a medias; al deshacer, la base queda idéntica.
- El CLI de Supabase deja la misma base que el paquete, y después no encuentra nada pendiente.
- Una revisión de seguridad independiente no encontró fallas críticas ni altas, ni forma de cruzar organizaciones.
- En la base real, solo leyendo: está en la migración esperada y `postgres` tiene los permisos que el paquete necesita.

Repetir: `node supabase/scripts/check-package.ts --cli`. Si cambia una migración pendiente, regenerar antes con `node supabase/scripts/build-package.ts`.

## Conocido y aceptado

- **Un plano con versiones no se puede borrar** (R-3), y por eso tampoco la cuenta de quien lo hizo. A quien se va se le quita la membresía. Cambiarlo es una decisión de Amaru: borrar un plano sería para siempre.
- **Una escena se puede aprobar con archivos provisionales.** Así era antes. El bloqueo corresponde a la entrega (`CONTEXT.md`), que todavía no existe.
- **Fotos de una pieza borrada en Levanta:** quedan hasta que la app las borre. Hay que resolverlo al escribir esa app.
- **Una cuenta sin organización que ya conozca dos códigos internos** puede saber si un plano es de cierta organización, por el mensaje de error. Pasa desde W09 en otras tablas y no muestra ningún dato.
