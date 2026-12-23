# apps/web

App Next.js (TypeScript, App Router). Interfaz en español (Chile), componentes estilo shadcn/ui
(copiados a mano, ver `components/ui/`). Qué hace y para quién: `docs/PRODUCTO.md`.

## La app simple (D50, D51)

| Ruta             | Quién             | Qué hace                                                                                        |
| ---------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `/planos`        | Miembros          | Mis planos. Es la primera pantalla                                                              |
| `/planos/nuevo`  | Arquitecto, admin | Foto del croquis y explicación, o un PDF o DXF de CAD con vista previa                          |
| `/planos/[id]`   | Miembros          | El plano, la foto y la conversación. Corregir, aceptar, deshacer y exportar: arquitecto y admin |
| `/aprendido`     | Miembros          | Lo que el arquitecto le enseñó a la IA                                                          |
| `/api/planos/**` | Arquitecto, admin | Mensajes, decisión, estado, foto y archivos                                                     |

- `lib/sketch/`: instrucciones de la IA (`prompt.ts`), forma de su respuesta (`reply.ts`) y lectura con comprobación de medidas y una vuelta de corrección (`read.ts`). `second-look.ts` es la segunda mirada: a la vez que la primera lectura de una foto, otro modelo copia solo los números y las puertas, sin ver la respuesta de la primera, y el código compara. Donde no coinciden, la medida queda dudosa y se pregunta con las dos lecturas; el dibujo no cambia. Nunca se la espera: si falla o llega después que la lectura, no se usa.
- `lib/plans/`: `state.ts` deduce de las filas qué versión vale, qué está pendiente y qué se deshizo; `store.ts` lee y guarda con la sesión de la persona (sin `service_role`); `jobs.ts` guarda en memoria las lecturas en curso (un solo proceso); `sheet-file.ts` llama al exportador de Python.
- `lib/understand/`: órdenes cortas (`POST /api/planos/[id]/orden`): reglas sin IA (`quick.ts` y `draft.ts`, que también arma las opciones cuando falta un solo dato), modelo chico (`interpret.ts`) y comprobación de lo que respondió contra lo que se dijo (`check.ts`). Una a la vez por plano.
- `lib/corrections/`: qué se pidió, qué se entendió y cómo terminó. `lib/costs/shared.ts`: registro de costos del proceso y tope diario.
- `components/plan/`: la pantalla.
- Probar la lectura con una foto y la IA de verdad: `evals/sketch/run.ts`.
- Medir la lectura con croquis de respuesta conocida: `evals/sketch/make.ts` dibuja las fotos y `evals/sketch/measure.ts` las lee con la IA de verdad y pone nota. Lo que más importa son los errores callados. `--hard` saca fotos malas, `--seed` cambia la letra y la cámara, y `--check` mide también la segunda mirada: qué descubre y cuántas falsas alarmas da.

Variables de entorno, además de las de Supabase:

| Variable                   | Por defecto                   | Para qué                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`              | ninguno                       | `claude-cli` usa la suscripción de este computador (D44)                                                                                                                                                                                                                                                                                     |
| `AI_MODEL_SKETCH`          | `claude-opus-5-5`             | modelo que lee los croquis                                                                                                                                                                                                                                                                                                                   |
| `AI_MODEL_SKETCH_FALLBACK` | `claude-sonnet-5-5`           | el que entra si el primero llega a su límite de uso                                                                                                                                                                                                                                                                                          |
| `AI_MODEL_SKETCH_CHECK`    | `claude-sonnet-5-6`           | segunda mirada a los números de una foto nueva. Vacía (`AI_MODEL_SKETCH_CHECK=`) la apaga. Cuenta para el tope del día como cualquier llamada (`sketch_check` en el registro) y ocupa uno de los dos turnos de la CLI hasta 45 segundos                                                                                                      |
| `AI_SKETCH_EFFORT`         | `low`                         | `low`, `medium` o `high`                                                                                                                                                                                                                                                                                                                     |
| `AI_MODEL_COMMAND`         | `claude-haiku-5-5`            | modelo chico que entiende las órdenes cortas ("córrela 50 a la derecha")                                                                                                                                                                                                                                                                     |
| `AI_DAILY_LIMIT_USD`       | `5`                           | tope de gasto en IA por organización y por día (hora de Chile). Se revisa antes de cada llamada, a precio de API aunque se use la suscripción. `0` apaga la IA; un valor que no se entiende vale 5                                                                                                                                           |
| `ARQUIAGENT_DATA_DIR`      | ninguna                       | carpeta, fuera del repo, con el registro de costos (`costs/`) y el de correcciones (`corrections/`), un archivo por organización, y las fotos del render (`fotos/`), cada una con su plano y su maqueta. Sin ella las fotos solo se descargan. Sin ella los dos viven en memoria y **se pierden al reiniciar**, también lo gastado en el día |
| `CAD_PYTHON`               | `.venv/bin/python` de la raíz | Python que exporta el DXF y el PDF                                                                                                                                                                                                                                                                                                           |

### Qué guarda cada mensaje

- **Corrección nueva**: da por buena la propuesta que estaba en pantalla (D53) y la lectura parte de ahí.
- **Respuesta a una pregunta** (el formulario lleva `answers`: el id de la propuesta que preguntó): no acepta nada. La lectura nueva se guarda sobre la misma versión con las operaciones pendientes más las suyas, y la anterior queda `superseded`. "Deshacer" descarta todo y "Está bien" lo acepta todo.
- **Volver a una versión** (`POST /api/planos/[id]/restaurar`, `{ version, seen }`): guarda una versión nueva igual a esa; ninguna se edita ni se borra.
- **Plano que la app no entiende** (más nuevo o dañado): `readDoc` lanza `PLAN_NEWER` o `PLAN_UNREADABLE`. La página lo avisa y no deja cambiar ni exportar; nunca se muestra en blanco.

### Plano de CAD (PDF o DXF)

| Ruta (`/api/planos/importar…`) | Qué hace                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/leer`                        | Lee el archivo con la página, la zona y la escala pedidas. No guarda nada                                                                        |
| (sin más)                      | Lo vuelve a leer en el servidor, aplica las correcciones y lo deja como propuesta pendiente sobre una hoja en blanco. El original va a `sources` |
| `/nombres`                     | Le pide a la IA nombres para los equipos dudosos. Solo van los textos de cada equipo, su tamaño y su recinto                                     |

- `lib/imports/`: `file-kind.ts` reconoce el archivo por su contenido, `contract.ts` es el contrato con el lector (`services/cad-worker/src/cad_worker/plan_import/CONTRATO.md`), `read-file.ts` lo corre en un proceso aparte y borra siempre el archivo temporal, `changes.ts` aplica las correcciones (el mismo código en la pantalla y en el servidor).
- Del navegador nunca llegan operaciones: solo el pedido y las correcciones. Con la escala en duda no se crea nada hasta que la persona la confirma o indica una medida.
- Leer puede pasar de un minuto y Safari corta antes: `slow.ts` empieza a contestar con espacios. Un error tardío llega con 200 y `x-slow`; lo entiende `components/plan/request.ts`.
- El recuadro no lleva `accept`: Safari no conoce `.dxf` y con una lista puede dejarlo en gris.
- `proxyClientMaxBodySize` (`next.config.mjs`) tiene que ser mayor que `IMPORT_MAX_BYTES`: si no, Next corta el archivo sin avisar.

### La mesa: corregir tocando, hablando o con el lápiz

| Ruta (`/api/planos/[id]/…`) | Qué hace                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cambio`                    | Una orden exacta (botones, teclado, lápiz). El servidor la calcula de nuevo con `resolveCommand` y la deja como propuesta. De la pantalla nunca llegan operaciones              |
| `orden`                     | Una frase corta, escrita o hablada. Si queda clara, la deja propuesta en la misma petición; si no, pregunta. `ORDERS_NOT_READY` o `escalate`: la pantalla la manda a `mensajes` |
| `aprender`                  | Después de "No era eso", qué estaba mal. Cierra la anotación de la frase (`lib/plans/learning.ts`)                                                                              |

`/planos/[id]/versiones` entrega los dibujos del historial.

- Lo azul se calcula primero en la pantalla (`components/plan/use-commands.ts`) con el mismo código del servidor (`lib/plans/run-command.ts`). Toques seguidos sobre la misma pieza se juntan en un solo cambio.
- `components/plan/workspace.tsx` arma la mesa. Debajo del plano hay siempre una sola franja: el aviso, la pregunta o la propuesta del momento.
- La maqueta entra por `scene` en `Workspace`; sin ella, su botón queda apagado.
- "No" a "¿Lo recuerdo para la próxima?" se guarda en ese equipo, no en la cuenta.

### Demostración local

```sh
pnpm --filter @arquiagent/web demo:seed                      # planos de ejemplo
pnpm --filter @arquiagent/web demo   # http://localhost:3461/planos
```

Corre sin base alojada y con una persona de prueba que ya entró. Solo escucha en este computador y se niega a correr en producción (`next build` y `next start` fallan con la marca puesta). Los datos quedan en `.demo/`, fuera de git. `demo:seed` deja como nuevos sus tres planos y no toca los demás. Código en `lib/demo/`: solo `flag.ts` se importa de forma directa.

| Variable                   | Por defecto      | Para qué                                                                                                  |
| -------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `ARQUIAGENT_DEMO`          | apagada          | `1` la enciende (la ponen los dos comandos)                                                               |
| `ARQUIAGENT_DEMO_DIR`      | `apps/web/.demo` | carpeta con los datos                                                                                     |
| `ARQUIAGENT_DEMO_AI`       | ninguno          | la demostración usa un lector de mentira, sin red ni costo. Con `real` usa la IA de `AI_PROVIDER` y gasta |
| `ARQUIAGENT_DEMO_DELAY_MS` | `1200`           | cuánto demora el lector de mentira                                                                        |

Lo que sigue describe las pantallas de W11 y W15, en pausa pero accesibles por dirección.

## Rutas (W11)

| Ruta                                      | Quién                        | Qué hace                                                                                                    |
| ----------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `/ingresar`                               | Público                      | Correo y contraseña                                                                                         |
| `/recuperar`                              | Público                      | Envía el enlace de recuperación (misma respuesta exista o no la cuenta)                                     |
| `/restablecer`                            | Con enlace                   | Nueva contraseña (mínimo 12)                                                                                |
| `/auth/callback`                          | Enlaces de correo            | Abre la sesión (PKCE o `token_hash`); si el enlace no sirve, vuelve a `/ingresar?error=enlace` con un aviso |
| `/sin-acceso`                             | Con sesión, sin organización | Avisa que la cuenta no tiene organización y permite cerrar sesión                                           |
| `/proyectos`                              | Miembros                     | Lista de proyectos                                                                                          |
| `/proyectos/nuevo`                        | Operador, admin              | Crea proyecto en blanco, con imagen o con PDF de fondo                                                      |
| `/proyectos/[id]/fondo`                   | Arquitecto, operador, admin  | Sube el fondo a Storage (`sources`), tras autorizar en servidor                                             |
| `/proyectos/[id]/calibrar`                | Arquitecto, operador, admin  | Calibra la escala con dos puntos y la distancia real en mm (el servidor recalcula)                          |
| `/proyectos/[id]/revisiones/[revisionId]` | Miembros                     | Revisión del plano con el botón Exportar (W15; la cola de trabajos aplica RLS)                              |
| `/admin/proyectos`                        | Admin                        | Todos los proyectos de la organización                                                                      |
| `/admin/usuarios`                         | Admin                        | Invita usuarios (correo) y cambia roles                                                                     |

Fondo y escala (D34): el arquitecto sube el fondo y calibra la escala en los proyectos de su organización. La base solo le deja cambiar `project.settings` (RLS `project_update_architect` y el disparador `project_guard_architect_update`). Crear proyectos sigue siendo de operador y admin.

Archivos (D35): máximo 50 MB; fondos en PNG, JPG, WEBP o PDF (el bucket `sources` acepta además DXF y DWG). Se valida el tipo declarado y la extensión antes de subir, y la firma del contenido en el servidor después de subir. El bucket tiene el mismo límite y la misma lista de tipos. El fondo se muestra con una URL firmada de 15 minutos (`getBackgroundUrl`), nunca con descarga por sesión.

`project.settings` (claves en inglés, `lib/projects/settings.ts`): `background` (`type`, `path`, `name`, `width`, `height`, `unit`) y `calibration` (`p1`, `p2`, `distanceMm`, `distanceUnits`, `mmPerUnit`). Las demás claves se conservan sin validar (la semilla trae `scale` y `tolerance_mm`). El objeto del fondo en Storage se llama `background-<token>-<nombre>.<ext>`.

`proxy.ts` refresca la sesión y redirige a `/ingresar` cualquier ruta no pública. Con sesión pero sin organización, las páginas llevan a `/sin-acceso`, no a `/ingresar` (eso era un bucle con el proxy). Las reglas están en `lib/auth/access.ts`.

Invitación: el administrador invita desde `/admin/usuarios` (se crean la cuenta y la membresía). El correo usa `supabase/templates/invite.html`, que lleva el `token_hash` a `/auth/callback?type=invite&next=/restablecer`; ahí el invitado crea su contraseña y entra a `/planos`. `/restablecer` acepta una sesión abierta por un enlace en los últimos 30 minutos (`lib/auth/recovery.ts`; Supabase la marca `otp`, sea invitación o recuperación). **El proyecto alojado de Supabase necesita la misma plantilla** (Auth > Email Templates > Invite user, con el mismo enlace): con la plantilla por defecto el enlace no abre la sesión en la app.

Exportar (W15): el botón llama a la acción de servidor `requestExport` (`lib/exports/actions.ts`), que toma la sesión de las cookies y pasa el JWT del usuario a la misma lógica de `POST /api/projects/:projectId/exports` (`handleExport`). La RLS de `job` decide: operador y admin encolan; el resto recibe "solo operadores pueden exportar".

Un segmento dinámico se llama igual en toda la app (`/proyectos/[id]`, aunque esté en otro grupo): con dos nombres, `next build` pasa pero `next start` no arranca. `tests/route-slugs.test.ts` lo revisa.

## Estructura

- `lib/supabase/`: clientes (navegador, servidor con cookies, admin con service_role solo en servidor).
- `lib/projects/`: lógica pura (calibración, rutas de Storage, tipos y firmas de archivo, URL firmadas, esquemas de `project.settings`).
- `lib/auth/session.ts`: usuario y membresía; `requireRole` protege las páginas. `lib/auth/roles.ts`: qué rol ve cada acción. `lib/auth/access.ts`: a dónde va cada visita según sesión y membresía.
- `lib/exports/`: exportación (W15): reglas de la petición, `handleExport` y la acción de servidor con la sesión de cookies.
- `lib/database.types.ts`: tipos generados por W09 (no editar). `lib/supabase/database.ts` los envuelve.
- `e2e/`: pruebas Playwright contra la base local de Supabase CLI (ver abajo). `e2e/bin/claude` ocupa el lugar de la IA: `sketch.spec.ts` recorre la app completa sin red ni costo.

## Cómo se verifica

```sh
pnpm --filter @arquiagent/web lint
pnpm --filter @arquiagent/web typecheck
pnpm --filter @arquiagent/web test        # pruebas unitarias (tests/)
pnpm --filter @arquiagent/web build
```

E2E (necesita Docker y Supabase CLI; mismos pasos que el job `e2e` de CI), desde la raíz del repo o del worktree:

```sh
# Una sola pila a la vez: los contenedores se llaman por project_id (supabase_*_arquiagent).
supabase start -x logflare,vector,realtime,imgproxy,edge-runtime,postgres-meta,studio,supavisor,mailpit
# Claves solo en la sesión de la terminal, nunca en archivos del repo.
eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=' | sed 's/^/export /')"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
pnpm --filter @arquiagent/web build
CI=true pnpm --filter @arquiagent/web test:e2e   # CI=true: no reutiliza otro servidor en el puerto 3100
supabase stop --no-backup
```

Las pruebas E2E se niegan a correr contra cualquier URL que no sea local. Las contraseñas de prueba se
generan en cada corrida (`e2e/global-setup.ts`) y no quedan en el repo.
