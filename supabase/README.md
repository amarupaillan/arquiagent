# supabase/ · Base de datos, RLS y acceso (W09)

Esquema de ArquiAgent en Postgres (Supabase): migraciones, políticas RLS, buckets de Storage,
semilla de desarrollo, configuración de Auth y las pruebas que demuestran cada permiso.
Fuente del esquema: `docs/DATA_MODEL.md`. Reglas de acceso: `docs/PLAN.md` A1 y A15.

## Contenido

| Ruta          | Qué es                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `migrations/` | Migraciones en orden. Todo el esquema inicial de DATA_MODEL, disparadores, RLS, rol de agente y Storage           |
| `seed.sql`    | Una organización y un proyecto de ejemplo. Idempotente. Sin datos reales ni secretos                              |
| `config.toml` | Auth con email y contraseña, registro deshabilitado, contraseña mínima de 12; Storage local con 50 MB por archivo |
| `tests/`      | Pruebas Vitest de cada política (positiva y negativa), disparadores, semilla y tipos                              |
| `paquete/`    | Archivos para pegar en Supabase, uno por entrega, y cómo deshacer cada uno                                        |
| `scripts/`    | Arranque de PostgreSQL local y generador de tipos TypeScript                                                      |

Tipos generados para la web: `apps/web/lib/database.types.ts` (no editar a mano).

## Cómo se verifica

```sh
pnpm --filter @arquiagent/supabase test       # pruebas de permisos e integridad
pnpm --filter @arquiagent/supabase gen:types  # regenera apps/web/lib/database.types.ts
```

Las pruebas arrancan un PostgreSQL 17 embebido (`embedded-postgres`, sin Docker) y aplican
`tests/fixtures/supabase-stub.sql` (simulación de `auth`, `storage` y roles de Supabase; nunca se
aplica a un proyecto real), luego las migraciones y la semilla. Cada prueba corre dentro de una
transacción que se revierte. Las identidades se simulan con `SET ROLE authenticated | anon | agent_role`
y `request.jwt.claims`; nunca con superusuario ni BYPASSRLS.

Entorno usado en W09: MCP `supabase` no disponible y `runner/flags/supabase-ready` ausente, por lo que
no se aplicó nada a un proyecto remoto. Migración verificada solo en local.

## Roles de base de datos

| Rol             | Quién lo usa                           | Notas                                                        |
| --------------- | -------------------------------------- | ------------------------------------------------------------ |
| `anon`          | Visitantes sin sesión                  | Sin ningún privilegio en `public`. Nada se lee               |
| `authenticated` | Navegador, con sesión de Supabase Auth | Lo que permite RLS según `membership.role`                   |
| `service_role`  | Servidor de Next.js y workers          | Tiene BYPASSRLS. Nunca llega al navegador ni a una migración |
| `agent_role`    | `arquiagent-mcp`                       | NOLOGIN, sin superusuario, sin BYPASSRLS. Ver abajo          |

## Matriz de permisos

Roles confirmados en D34 (`trainer` llega con W29). El resto de la matriz sigue siendo la propuesta de W09.

| Acción                                                                                        | viewer | architect | operator | admin |
| --------------------------------------------------------------------------------------------- | :----: | :-------: | :------: | :---: |
| Leer datos de su organización                                                                 |   sí   |    sí     |    sí    |  sí   |
| Crear proyectos: cada plano es uno (D51)                                                      |   no   |    sí     |    sí    |  sí   |
| Editar nombre y cliente de un proyecto                                                        |   no   |    no     |    sí    |  sí   |
| Borrar proyectos de su organización (D34)                                                     |   no   |    no     |    sí    |  sí   |
| Mandar un plano a la papelera y recuperarlo (`project.trashed_at`, D57)                       |   no   |    sí     |    sí    |  sí   |
| Fondo y escala del proyecto (solo `project.settings`, D34)                                    |   no   |    sí     |    sí    |  sí   |
| Crear planos, trazos, intenciones                                                             |   no   |    sí     |    no    |  sí   |
| Guardar la lectura de un croquis como propuesta pendiente (D51)                               |   no   |    sí     |    no    |  sí   |
| Aceptar, editar o rechazar propuestas                                                         |   no   |    sí     |    no    |  sí   |
| Enseñar o borrar una lección (`learned_note`, D51)                                            |   no   |    sí     |    no    |  sí   |
| Anotar, cerrar u olvidar una corrección (`correction`)                                        |   no   |    sí     |    no    |  sí   |
| Aprobar revisiones                                                                            |   no   |    sí     |    no    |  sí   |
| Buscar, guardar y quitar productos en borrador; registrar sus archivos, siempre provisionales |   no   |    sí     |    sí    |  sí   |
| Permitir, nombrar y quitar sitios del catálogo (D56)                                          |   no   |    sí     |    sí    |  sí   |
| Medir en Levanta y traer una pieza (esquema `levanta`)                                        |   no   |    sí     |    no    |  sí   |
| Escanear, pedir la reconstrucción, fijar la escala y confirmar equipos (esquema `levanta`)    |   no   |    sí     |    no    |  sí   |
| Confirmar archivos, presupuesto, cola de render                                               |   no   |    no     |    sí    |  sí   |
| Ver costos (vistas y `cost_ledger`, `budget`)                                                 |   no   |    no     |    sí    |  sí   |
| Gestionar membresías y organización                                                           |   no   |    no     |    no    |  sí   |

Cambios de rol propio: nadie puede crear, cambiar ni quitar su propia membresía (disparador
`membership_guard_own`). Sin sesión de usuario (migraciones, seed, service_role) el disparador no aplica.

## Inmutabilidad, aprobación y obsolescencia

- `revision`: `doc`, `ops`, `kind`, `seq`, `org_id`, `project_id`, `parent_id`, `based_on`, `created_by`
  y `created_at` no cambian nunca (disparador). `DELETE` y `TRUNCATE` se rechazan, incluso como superusuario.
  Consecuencia: borrar un proyecto con revisiones falla por la cascada. Ver decisiones pendientes.
- Los clientes solo tienen grant de `UPDATE (status)`. `stale` y los campos de aprobación los fija el servidor.
- Aprobar exige `auth.uid()` con rol `architect` o `admin` en la organización de la revisión.
  Un operador recibe 0 filas (su política no ve la fila para aprobar). Un agente no tiene `UPDATE`.
  `approved` es terminal.
- Obsolescencia: al aprobar un `plan` o `survey`, las escenas del mismo proyecto que se basaron en otra
  revisión de ese tipo (la anterior) quedan `stale = true`, y sus `render_job` en `queued` pasan a `stale`.
  Las que están en `running` no cambian.
- Licencia: aprobar una escena exige que cada `nodes[].asset_id` sea un uuid de un `asset` de la misma
  organización con `license` no vacía. `materials` (`"asset:tex_41"`) aún no se valida; ver decisiones.

- Actor de decisión, en INSERT y en UPDATE: una propuesta distinta de `pending` (incluido `superseded`) exige `decided_by = auth.uid()` de architect o admin; `pending` exige `decided_by` y `decided_at` null. Un catálogo `confirmed` exige `confirmed_by = auth.uid()` de architect o admin; un borrador exige `confirmed_by` null. Un service_role o superusuario sin uid no puede marcar `superseded` ni confirmar (pendiente de decidir, ver PR).
- `catalog_item` confirmado es inmutable (disparador). Para cambiarlo se crea otro ítem. Excepción de admin con motivo: pendiente.
- `proposal` decidida (no `pending`) es inmutable (disparador).
- `render_batch.cap_usd` solo sube mientras el lote está en `queued` (disparador). Bajarlo siempre se permite.
- `revision.based_on` apunta a revisiones de la misma organización, proyecto y tipo (disparador al insertar).

## Costos

`authenticated` no tiene grant sobre `proposal.cost_usd`, `agent_task.cost_usd`, `render_job.est_cost_usd`,
`render_job.real_cost_usd`, `render_batch.cap_usd` ni `render_batch.total_cost_usd`. Los operadores y
admins leen esos valores por vistas con `security_barrier` (`proposal_costs`, `agent_task_costs`,
`render_job_costs`, `render_batch_costs`) que filtran por rol. `cost_ledger` y `budget` se filtran con RLS.

Consecuencia para la app: `select *` sobre esas tablas falla con permiso denegado. La app pide columnas explícitas.

### Datos de ejecución (job y agent_task)

`job` y `agent_task` guardan datos que no deben ver todos los miembros: `job.payload`, `job.result`, `job.error`, `agent_task.input`, `agent_task.progress`, `agent_task.raven_session` y `agent_task.cost_usd`.

- `authenticated` tiene grant de columnas solo sobre datos de estado (`job`: id, tipo, estado, intentos, fechas; `agent_task`: id, agente, estado, fechas).
- El detalle se lee por `job_details` y `agent_task_details`: vistas que el dueño `postgres` ejecuta con `security_barrier` y un filtro por rol (`architect`, `operator`, `admin`). Un viewer obtiene 0 filas.
- Pendiente: si `architect` debe leer `job_details.payload` y `job_details.result`. DATA_MODEL no lo fija y pueden contener costos. Hoy sí puede leerlos.
- Se usó la vista en lugar de `security_invoker` a propósito: `security_invoker` exigiría grants de tabla para `authenticated`, que es justo lo que se quita.

## Agente (`agent_role`)

Lee su organización. Escribe solo columnas y estados acotados:

- `proposal`: pendiente, `source` `agent:%`. No puede escribir `decided_by`, `decided_at`, `final_ops`, `cost_usd` ni `resulting_revision_id` (sin grant).
- `asset`: siempre `provisional = true`; `license` solo `CC0`, `CC-BY-4.0` o `manufacturer`; `storage_path` debe empezar por el uuid de su organización (CHECK en la tabla).
- `catalog_item`: solo borrador, sin `confirmed_by`. Confirmar lo hace un architect.
- `job`: solo `cad.import`, `scene.generate`, `scene.preview` y `asset.normalize`, en cola. `attempts` y `max_attempts` no son escribibles; los fija el esquema.
- `agent_action_log`.

Sin `UPDATE` ni `DELETE` en ninguna tabla. Sin `revision`, `membership` ni `budget`. Las referencias de cada fila (proyecto, revisión, asset, lote, `based_on`) deben ser de su misma organización (disparadores).

### Organización del agente: vínculo por login

La organización **no** sale de `app.org_id` ni de `set_config`: cualquier sesión puede fijar un GUC con `SET`, así que no es frontera de confianza. La organización sale de `private.agent_org_binding(role_name, org_id)`, buscada por `session_user` (el login con el que se conectó el servicio; `SET ROLE` no lo cambia). La tabla no tiene privilegios para ningún rol de app ni de agente. Sin fila para el login, la función devuelve null y no hay filas (falla cerrado).

Alta de un agente, uno por organización, por el operador (fuera de las migraciones; el secreto vive en el gestor de secretos del VPS):

```sql
create role arquiagent_mcp_<org_corto> login password '<secreto del gestor>' in role agent_role;
insert into private.agent_org_binding (role_name, org_id)
values ('arquiagent_mcp_<org_corto>', '<org uuid>');
```

Límites que quedan:

- Quien tenga la contraseña de un login obtiene **su** organización y no puede cambiarla (no escribe la tabla ni cambia de login).
- Un login comprometido compromete su organización: rotar la contraseña y, si hace falta, quitar la fila del vínculo.
- `set_config` sigue concedido como siempre (PostgREST lo usa en `authenticated`). No es frontera y las políticas no lo leen.
- Un agente tiene una sola organización por login. Multi-organización exige un login por organización.

## Storage

Buckets privados (`sources`, `exports`, `scenes`, `renders`, `assets`, `snapshots`). Ruta obligatoria:
`<org_uuid>/<...>`. La organización sale del prefijo y se valida contra `membership`.

| Bucket           | Lee      | Escribe                                                                                                       |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| sources, exports | miembros | architect, operator, admin (sources y exports). `sources`: 50 MB y solo PDF, PNG, JPEG, WEBP, DXF y DWG (D35) |
| scenes           | miembros | architect, admin                                                                                              |
| assets           | miembros | operator, admin                                                                                               |
| renders          | miembros | nadie (lo escribe el worker de render)                                                                        |
| snapshots        | nadie    | nadie (lo escribe el servidor)                                                                                |

No hay UPDATE ni DELETE para usuarios. La retención (30 días de `snapshots`, últimas 10 escenas) es un
job pendiente, no una política.

## Escaneos de Levanta v2

Migración `20261222160000_levanta_scan.sql`. El estado de `levanta.scan` va `uploading`, `queued`, `running` y termina en `ready` o `failed`.

1. La app crea el escaneo (`id`, `org_id`, `survey_id`, `photo_count`) y sube las fotos a `<org>/<pieza>/<escaneo>-<foto>.jpg` del bucket `levanta`.
2. Con todas arriba llama a `levanta.request_scan(escaneo)`. Es la única forma de crear un trabajo `scan.reconstruct`: ni operator ni admin lo insertan a mano.
3. El worker toma el trabajo de la cola y llama a `start_scan` con el id del trabajo y su número de intento (`attempts`). Usa la organización, la pieza y la cantidad de fotos que le responde, no las del `payload`. Si responde `ready`, ya estaba hecho y solo cierra el trabajo.
4. Termina con `finish_scan`, con el mismo trabajo e intento, y con la geometría o un código de error; después cierra el trabajo. Lo ya listo no se pisa.
   - **Un error en `finish_scan` es definitivo**: el escaneo queda `failed`, y el trabajo se cierra como fallido y sin reintento. Un error pasajero (red, memoria, un servicio caído) no se manda ahí: se le deja a la cola, que reintenta.
   - Si responde `55000`, el turno ya no vale: otro worker tomó el trabajo, o se canceló y se pidió de nuevo. Se descarta lo hecho.
5. Si la cola cierra el trabajo sin resultado, el escaneo queda `failed` con `JOB_FAILED`, `JOB_CANCELLED` o `JOB_WITHOUT_RESULT`, y se puede pedir de nuevo.

Para armar el modelo, primero `load_scan_model(escaneo, clave)`: trae la geometría y lo ya armado con esa clave. Solo si `built` viene nulo se llama a la IA, y se guarda con `save_scan_model`.

`service_role` entra por esas cuatro funciones y no tiene permiso sobre ninguna tabla de `levanta`. La app no puede leer `scan_model.cost_usd`: pide las columnas por su nombre, porque `select *` falla.

**Pendiente contra Storage real:** el modelo GLB lo sube solo el servidor. La regla mira el nombre del archivo y `metadata ->> 'mimetype'`, y lo segundo depende de que Storage entregue `metadata` al revisar el permiso. Así está en su código, pero aquí solo se probó con la simulación. Antes de usarlo, probar en el proyecto real que una persona no puede subir un GLB con nombre `.jpg`.

La base no comprueba que las fotos hayan llegado: el worker las cuenta contra `photo_count`. Tampoco revisa la geometría por dentro, solo que sea un objeto de hasta 2 MB: quien la escribe la valida con `packages/scan-contract`.

## Semilla y usuarios

`seed.sql` crea una organización y un proyecto de ejemplo. La membresía de administración se crea solo si
existe el usuario `admin-ejemplo@ejemplo.invalid` en `auth.users`. Flujo de invitación: el operador invita
desde Auth (API admin con `service_role`, solo en servidor) y vuelve a correr la semilla. Sin
registro abierto (`config.toml`). La interfaz de login es de W11.

Plantilla de invitación: `templates/invite.html` (registrada en `config.toml`, `[auth.email.template.invite]`)
lleva el `token_hash` a `/auth/callback?type=invite&next=/restablecer`, donde el invitado crea su contraseña.
El proyecto alojado necesita la misma plantilla en Auth > Email Templates > Invite user: con la plantilla por
defecto el enlace no abre la sesión en la app.

## Convenciones y excepciones

- `id uuid`, `org_id`, `created_at` en todas las tablas, salvo: `membership` y `source_allowlist` (PK compuesta),
  `budget` (PK `org_id`), `cost_ledger` y `agent_action_log` (`id bigint`). `render_batch` lleva `created_at`
  aunque DATA_MODEL no lo lista (convención).
- Unidades en milímetros. `check` en todos los campos con dominio cerrado o no vacío.
- Funciones de seguridad: `security definer` con `search_path = ''`, sin `execute` para `public` ni `anon`.
  Ninguna confía en `raw_user_meta_data` ni `raw_app_meta_data`. El rol sale de `membership`.
