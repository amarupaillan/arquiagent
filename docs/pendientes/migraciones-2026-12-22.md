# Migraciones pendientes de Supabase: análisis y plan

2026-12-22. **No se aplicó nada en la base real**: solo lecturas. Las pruebas corrieron en un Postgres local.

## Resumen

- La base real tiene las 9 migraciones de `main`, con el mismo contenido que el repo. Ninguna de las 4 nuevas está aplicada.
- Las 4 **no chocan entre sí**. Se aplican en cualquier orden y la base queda igual.
- Conviene **no unirlas ni aplicarlas todas ahora**: primero la librería, cuando se publique la versión que la usa; Levanta, cuando exista su app.
- **Hay que corregir una falla en la de la librería antes de aplicarla** (sección 2).
- Los planos de ejemplo del papá **no están en Supabase**: están en un archivo de este Mac, sin respaldo automático.
- Cerrar el registro y dejar el MCP en solo lectura se puede hacer hoy, sin esperar las migraciones.

## 1. Estado real hoy

| | |
|---|---|
| Migraciones aplicadas | `20261209120000` a `20261211233127` (9). Texto comparado con el repo: igual |
| Base | Postgres 17.12, 13 MB |
| Organización "Techline" (dueño y papá) | 2 cuentas, **0 planos, 0 archivos** |
| Organización "Pruebas de la app" | 1 cuenta de prueba, 28 planos, 75 versiones, 27 archivos (3,5 MB) |
| Tablas que cambia la librería (`asset`, `catalog_item`, `source_allowlist`) | vacías |
| Registro público | **abierto** (`disable_signup: false`). Nadie ajeno se ha registrado: 3 cuentas, todas con organización |

**Datos del papá.** La demo del iPad guarda en `apps/web/.demo/` del worktree `integracion-2d-3d` (6 planos, 98 propuestas hoy). Git ignora esa carpeta. Se pierde si alguien borra el worktree o corre `infra/demo.sh --nuevo`. Las migraciones no la tocan, y tampoco la suben a Supabase.

**Otras ramas.** `orq-3d-render`, `integracion-2d-3d`, `redesign-ui` y `maqueta-y-render` no traen migraciones. Las cuatro llevan una propuesta sin activar, `docs/pendientes/correction-table.sql` (tabla `correction`). Quedaría como quinta migración, si se aprueba.

## 2. Qué choca

La librería se revisó en el commit `917ed39` de `libreria-equipos`. Si el archivo cambia, hay que repetir las pruebas.

| Tema | Resultado |
|---|---|
| Nombres | Sin choques: tablas, políticas, funciones y buckets distintos |
| Dependencias | Levanta 2 y 3 necesitan Levanta 1. La librería no depende de Levanta |
| RLS | Levanta no cambia permisos existentes. La librería sí, a propósito: el arquitecto podrá agregar productos, archivos provisionales y sitios permitidos; arquitecto, operador y admin podrán borrar productos en borrador |
| Datos | No cambia ninguna fila de planos, versiones ni archivos. Solo pone un tope de 50 MB al bucket `assets`, que está vacío |
| Orden | Si se aplica primero la librería (`110000`), `supabase db push` rechaza después las de Levanta (`100000` a `100200`) por tener fecha anterior |
| Git | Un solo conflicto en `supabase/`: el número 10 de la lista en `supabase/migrations/README.md`. Se resuelve dejando ambas entradas |

### Falla que hay que corregir en la librería

La columna nueva `catalog_item.created_by` se vacía al borrar la cuenta del autor. Si ese producto ya fue confirmado, el disparador que lo hace inmutable rechaza el cambio y **la cuenta no se puede borrar**. Hoy eso no pasa con quien crea un producto (sí con quien lo confirma).

Arreglo probado, para agregar al final de `20261222110000_library.sql`:

```sql
create or replace function private.guard_confirmed_catalog()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'confirmed'
     and not (new.created_by is null
              and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by') then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;
```

Va con su prueba en `library.test.ts`. El script para deshacer la librería tiene que volver a poner la función original, que está en `20261209120100_triggers.sql`.

### Dos riesgos de mezclar ramas

- Si las de Levanta llegan a `main`, el próximo `supabase db push` las aplica, aunque se corra por otra cosa.
- `supabase config push` expondría el esquema `levanta` en la API. Si el esquema aún no existe, la API de ArquiAgent podría dejar de responder. **No usar `config push`.**

## 3. Cómo manejarlas

**Orden recomendado**

1. Seguridad y respaldos: ahora.
2. Librería: junto con la versión de la app que la usa.
3. Levanta 1 (piezas): al partir la app con Expo. Levanta 2, con el botón "Traer de Levanta". Levanta 3, cuando haya fotos.

**No unirlas.** Son dos productos con fechas distintas. Separadas, se puede deshacer una sin tocar la otra.

**Renombrar Levanta al momento de aplicarla**, con una fecha posterior a la última aplicada. Se puede porque no está publicada, y evita `--include-all`. Hay que actualizar también las versiones en su script para deshacer.

**Aplicar con `supabase db push`, no con `apply_migration` del MCP.** El CLI registra la fecha del archivo y permite ensayar con `--dry-run`. Además deja que el MCP quede en solo lectura.

**Dónde probar**

| Opción | Sirve para | Estado |
|---|---|---|
| Postgres local (`check-pending-migrations.ts`) | orden, datos, deshacer, CLI | hecho |
| `supabase start` (Docker) | login, API y archivos de verdad | **falta**; Docker está apagado |
| Rama de Supabase | lo mismo, en la nube | exige plan de pago; no hace falta |

**Volver atrás**

- En `supabase/scripts/rollback/` hay un script para la librería y otro para las tres de Levanta. En local dejaron la base idéntica a como estaba.
- Ambos se niegan a correr si ya hay datos, salvo permiso explícito dentro de la misma transacción.
- El bucket `levanta` se vacía y se borra desde el panel, antes del script.
- **La app nueva es más difícil de devolver que la base**: guarda los planos en un formato que la versión actual muestra en blanco. Para eso sirve el respaldo.

### Resultado de las pruebas

- 266 pruebas en verde con las 4 migraciones juntas, y también con el arreglo puesto.
- Los dos órdenes, aplicar, deshacer y comparar permisos y datos: bien.
- CLI real contra la base local: con una tabla ocupada falla en unos 7 segundos y no deja nada a medias.
- La única comprobación en rojo es la falla de `created_by`; con el arreglo pasa.

Para repetirlas (unos 15 segundos):

```sh
node supabase/scripts/check-pending-migrations.ts <ruta a 20261222110000_library.sql> --cli
```

**Sin comprobar:** las reglas a través de la API y del Storage reales, el respaldo y su restauración, y el plan contratado de Supabase.

## 4. Plan para el agente que las aplique

Cada parte necesita el sí de Amaru. Si un paso falla, detenerse y avisar.

### A. Seguridad (se puede hoy)

1. **Cerrar el registro.** Panel de Supabase, Authentication > Sign In / Providers, apagar "Allow new users to sign up".
   Comprobar: `GET /auth/v1/settings` con la clave pública responde `disable_signup: true`; las dos cuentas de Techline entran; una invitación desde `/admin/usuarios` sigue funcionando.
2. **MCP en solo lectura.** En `~/.claude.json`, agregar `"--read-only"` a los `args` del servidor `supabase` y reiniciar las sesiones abiertas.
   Comprobar: `create table public.zz_prueba ()` tiene que fallar. Si no falla, borrar esa tabla y detenerse.
   `supabase-outreachwell` tampoco tiene `--read-only`; es otro proyecto, así que se pregunta aparte.
3. **El token sigue teniendo permiso de escritura** aunque el MCP no lo use. Revocarlo cuando ya no haga falta.
4. **Avisos del panel.** `private.agent_org_binding` aparece como crítica por no tener RLS. Se comprobó que `anon` y `authenticated` no pueden leerla: no está expuesta. Las 6 vistas "security definer" son a propósito (`supabase/README.md`).

### B. Respaldo (antes de cada aplicación)

1. Copiar `apps/web/.demo/` de `integracion-2d-3d` a una carpeta fuera del repo. **Conviene hacerlo hoy.**
2. Pedir la clave de la base con `request_secret` (`delivery: "file"`). Nunca por el chat.
3. Respaldar fuera del repo, en una carpeta con permisos `700` (incluye correos y claves cifradas):

   ```sh
   PGPASSWORD="$(cat "$archivo_clave")" pg_dump -h <host> -p 5432 -U <usuario> -d postgres -Fc \
     -n public -n private -n auth -n storage -n supabase_migrations -f arquiagent-<fecha>.dump
   ```
4. Descargar los archivos del bucket `sources`: el respaldo de la base no los incluye.
5. Restaurar en una base local y comparar: 28 planos y 75 versiones, o los que haya ese día. **Sin esta comprobación no se sigue.**

### C. Librería

1. En `libreria-equipos`: agregar el arreglo y su prueba, y completar el script para deshacer.
2. Repetir `check-pending-migrations.ts`: todo en verde.
3. Encender Docker, `supabase start` con las migraciones, y probar por la API: guardar un producto como arquitecto, subir su archivo, y que otra organización no vea nada.
4. Revisión de seguridad del diff, PR y merge según las reglas del repo. Sin las de Levanta.
5. Confirmar que nadie usa la app en ese momento y hacer el respaldo (B).
6. Desde esa versión del repo: `supabase link --project-ref ztvwvijaqzzyhrrwiyaj` y `supabase db push --remote --dry-run`. Debe listar **solo** `20261222110000_library.sql`. Si lista otra, detenerse.
7. `supabase db push --remote`. Si falla por tabla ocupada, repetir.
8. Comprobar: 10 migraciones en el historial, mismos planos y versiones que antes, avisos de seguridad sin novedades y la app actual abre un plano.
9. Recién entonces publicar la versión de la app que usa la librería.

Para deshacer: volver primero a la app anterior y después correr el script dentro de `begin; … commit;`.

### D. Levanta (cuando exista la app con Expo)

1. Traer de `db-levanta-compartida` solo la que se necesite y renombrarla con fecha nueva.
2. Repetir C.2 a C.8 con ese archivo.
3. **Después** de aplicar: Settings > API > Exposed schemas, agregar `levanta`. Nunca antes.
4. Comprobar que ArquiAgent sigue abriendo planos y que otra organización no ve la pieza de prueba.
5. Antes de usar las dos apps con la misma cuenta: cambiar "Salir" a `signOut({ scope: "local" })`. Hoy cierra la sesión en todos los equipos.

## Decisiones de Amaru

1. ¿Cerrar el registro y dejar el MCP en solo lectura ahora? Recomendado: sí.
2. ¿Copiar hoy los planos de la demo del papá? Recomendado: sí.
3. ¿El arquitecto puede permitir sitios nuevos para el buscador? La librería lo da por hecho y amplía quién maneja la lista de D20.
