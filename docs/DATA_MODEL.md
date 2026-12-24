# Modelo de datos

Una sola base: **Postgres en Supabase**. No hay Redis ni base vectorial en el MVP. Los archivos van a Supabase Storage.

Convenciones: todas las tablas llevan `id uuid`, `org_id`, `created_at`. Todas tienen RLS. Las unidades geométricas son milímetros.

## Esquema inicial (primera migración)

```sql
-- ── Identidad ────────────────────────────────────────────────
create table org (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create type member_role as enum ('admin','operator','architect','viewer');

create table membership (
  org_id uuid references org on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role member_role not null,
  display_name text,
  primary key (org_id, user_id)
);

-- ── Proyectos y revisiones ───────────────────────────────────
create type project_phase as enum ('plano','levantamiento','maqueta','render','entregado');

create table project (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  name text not null,
  client_name text,
  address text,
  phase project_phase not null default 'plano',
  settings jsonb not null default '{}',      -- escala, tolerancias, capas
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  trashed_at timestamptz,                    -- papelera (D57): null = está en la lista
  trashed_by uuid references auth.users on delete set null   -- lo pone la base, igual que la fecha
);

create type revision_kind as enum ('plan','survey','scene');
create type revision_status as enum ('draft','ready','approved');

create table revision (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  kind revision_kind not null,
  seq int not null,                           -- 1, 2, 3… por proyecto y tipo
  parent_id uuid references revision,
  based_on jsonb not null default '{}',       -- p. ej. { plan: <rev>, survey: <rev> } para una escena
  doc jsonb not null,                         -- documento completo (inmutable)
  ops jsonb not null default '[]',            -- operaciones aplicadas desde el padre
  status revision_status not null default 'draft',
  stale boolean not null default false,       -- un documento del que depende cambió
  created_by uuid references auth.users,
  approved_by uuid references auth.users,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, kind, seq)
);

-- ── Tinta, intenciones y propuestas ─────────────────────────
create table stroke (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  surface text not null,                      -- 'plan' | 'section:<id>' | 'scene_view:<id>'
  points jsonb not null,                      -- [[x,y,presión,inclinación,t],…] en mm
  tool text not null default 'pen',
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table intent (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  revision_id uuid not null references revision,
  surface text not null,
  stroke_ids uuid[] not null default '{}',
  transcript text,
  selected_entity_ids text[] not null default '{}',
  snapshot_path text,                         -- recorte enviado al modelo
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create type proposal_status as enum ('pending','accepted','edited','rejected','superseded');

create table proposal (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  revision_id uuid not null references revision,   -- revisión sobre la que se propone
  intent_id uuid references intent,
  source text not null,                       -- 'sketch' | 'realtime' | 'agent:<nombre>'
  ops jsonb not null default '[]',
  question jsonb,                             -- { text, options[] } si pregunta
  reading text,                               -- lo que entendió, en palabras
  details jsonb not null default '{}',        -- medidas leídas, supuestos, preguntas, avisos y lecciones (D51)
  confidence real,
  status proposal_status not null default 'pending',
  final_ops jsonb,                            -- lo que se aplicó tras editar
  resulting_revision_id uuid references revision,
  model text, latency_ms int, cost_usd numeric(10,5),
  decided_by uuid references auth.users,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- Lo que el arquitecto le enseñó a la IA: sus palabras, símbolos y costumbres (D51).
create table learned_note (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org on delete cascade,
  text text not null,                         -- 1 a 240 letras
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

-- Cuentas de portales de proveedores: una por persona, y solo ella la ve. `secret` va cifrado por la app
-- y la llave no está en la base. Columnas completas en 20261223150000_supplier_account.sql.
create table supplier_account (
  org_id uuid, user_id uuid, site text,         -- PK; (org_id, site) → source_allowlist, borra en cascada
  login text, catalog text, secret jsonb, state text,
  saved_at timestamptz, used_at timestamptz, terms_at timestamptz,
  permission text                               -- quién dio el permiso escrito, si el sitio lo exige
);

-- Lo que una persona pone en una línea de la cotización. La lista no se guarda: sale de revision.doc.
-- Columnas completas en supabase/migrations/20261222160000_quote_line.sql. Sin acceso para agent_role (D48).
create table quote_line (
  project_id uuid, org_id uuid, line_key text,   -- producto, o nombre con sus medidas
  unit_price integer,                            -- neto en CLP; null: el de catalog_item
  line_group text,                               -- 'buy' | 'make'; null: el que supone la app
  updated_by uuid, updated_at timestamptz,
  primary key (project_id, line_key)
);

-- Qué se le pidió a la IA, qué entendió y cómo terminó. Contrato: packages/plan-contract/src/corrections.ts.
-- Vence al año. Columnas completas en supabase/migrations/20261222130000_correction.sql.
create table correction (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org on delete cascade,
  project_id uuid not null references project on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  app text not null default 'arquiagent',
  at timestamptz not null default now(),
  surface text not null,                      -- 'sketch' | 'plan' | 'section' | 'scene' | 'texture' | 'render'
  asked jsonb not null, context jsonb not null, agent jsonb not null,
  cost jsonb,                                 -- oculto para authenticated
  outcome text not null default 'pending', wrong text, final jsonb
);

-- ── Catálogo y assets ───────────────────────────────────────
create table asset (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  kind text not null,                         -- 'texture' | 'hdri' | 'model' | 'datasheet' | 'photo'
  name text not null,
  source_url text,
  license text not null,                      -- 'CC0' | 'CC-BY-4.0' | 'manufacturer' | 'own' …
  attribution text,
  storage_path text not null,
  sha256 text not null,
  meta jsonb not null default '{}',           -- triángulos, resolución, dimensiones
  provisional boolean not null default false,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table catalog_item (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  category text not null,                     -- 'horno' | 'campana' | 'mesón' | 'refrigeración' …
  brand text, model text, sku text,
  dims_mm jsonb,                              -- { w, d, h }
  requirements jsonb not null default '[]',   -- [{ type, spec, source }]
  price jsonb,                                -- { amount, currency, kind: estimado|oferta|confirmado, source, date }
  datasheet_asset_id uuid references asset,
  model_asset_id uuid references asset,
  source_url text,
  status text not null default 'draft',       -- 'draft' | 'confirmed'
  confirmed_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table source_allowlist (
  org_id uuid references org,
  domain text,
  purpose text,                               -- 'catalog' | 'assets'
  primary key (org_id, domain)
);

-- ── Trabajos, agentes y render ──────────────────────────────
create type job_status as enum ('queued','running','done','failed','cancelled');

create table job (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid references project on delete cascade,
  type text not null,                         -- 'cad.import' | 'cad.export' | 'scene.generate' | …
  payload jsonb not null,
  idem_key text unique,
  status job_status not null default 'queued',
  attempts int not null default 0,
  max_attempts int not null default 2,
  heartbeat_at timestamptz,
  result jsonb, error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index job_queue_idx on job (type, status, created_at);

create table agent_task (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid references project on delete cascade,
  agent text not null,                        -- 'arquiagent-maqueta' …
  input jsonb not null,
  status job_status not null default 'queued',
  progress jsonb not null default '[]',       -- eventos copiados desde Raven
  raven_session text,
  cost_usd numeric(10,5) default 0,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table agent_action_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references org,
  agent text not null, tool text not null,
  args jsonb, result_summary text,
  at timestamptz not null default now()
);

create table render_batch (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  scheduled_at timestamptz not null,
  cap_usd numeric(8,2) not null,
  status job_status not null default 'queued',
  provider text not null default 'runpod',
  gpu_type text,
  total_cost_usd numeric(10,4) default 0,
  started_at timestamptz, finished_at timestamptz
);

create table render_job (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  scene_revision_id uuid not null references revision,
  camera_id text not null,
  quality text not null default 'final',      -- 'borrador' | 'final' | 'alta'
  settings jsonb not null,
  idem_key text not null unique,              -- hash(escena + cámara + ajustes)
  batch_id uuid references render_batch,
  status text not null default 'draft',       -- draft|estimated|queued|running|done|failed|stale|cancelled
  est_cost_usd numeric(8,4), real_cost_usd numeric(8,4),
  provider_job_id text,
  output_path text, seconds int, error text,
  requested_by uuid references auth.users,
  created_at timestamptz not null default now()
);

-- ── Costos ──────────────────────────────────────────────────
create table cost_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references org,
  project_id uuid references project,
  source text not null,                       -- 'llm' | 'stt' | 'scrape' | 'gpu'
  provider text, ref text,
  usd numeric(10,5) not null,
  at timestamptz not null default now()
);

create table budget (
  org_id uuid primary key references org,
  monthly_cap_usd numeric(8,2) not null default 150,
  batch_cap_usd numeric(8,2) not null default 10,
  llm_monthly_cap_usd numeric(8,2) not null default 60
);
```

## Reglas que la base hace cumplir

- **Revisión inmutable:** un disparador rechaza `UPDATE` sobre `doc` y `ops`. Solo se pueden cambiar `status`, `stale` y los campos de aprobación.
- **Aprobar:** solo un usuario con rol `architect` o `admin` puede pasar una revisión a `approved` (política RLS). El rol de los agentes no puede.
- **Obsolescencia:** al aprobar una revisión `plan` o `survey`, un disparador marca `stale = true` en las revisiones `scene` basadas en la anterior, y pasa sus `render_job` en cola a `stale`.
- **Licencia obligatoria:** `asset.license` es `not null`; una revisión `scene` no pasa a `approved` si referencia un asset inexistente.
- **Sin doble pago:** `render_job.idem_key` es único.

## Buckets de Storage (todos privados)

| Bucket | Contenido | Retención |
|---|---|---|
| `sources` | Planos base subidos (DXF, DWG, PDF, imágenes) | Permanente |
| `exports` | DXF, DWG y PDF generados | Permanente |
| `scenes` | `scene.glb`, `scene_full.glb`, previsualizaciones | Últimas 10 por proyecto |
| `renders` | PNG y EXR finales | Permanente |
| `assets` | Texturas, HDRI, modelos, fichas | Permanente |
| `snapshots` | Recortes enviados a la IA | 30 días |

## Realtime

Canales por proyecto para `proposal`, `revision`, `agent_task` y `render_job`. Así el iPad ve aparecer una propuesta de un agente o un render terminado sin recargar.

## Roles de base de datos

| Rol | Quién lo usa | Alcance |
|---|---|---|
| `authenticated` | Navegador | Lo que permite RLS según `membership.role` |
| `service_role` | API de Next.js en el servidor y workers | Total; nunca llega al navegador |
| `agent_role` | `arquiagent-mcp` | Lectura amplia; inserta en `proposal`, `asset`, `catalog_item` (borrador), `job`, `agent_action_log`; no actualiza `revision` |
