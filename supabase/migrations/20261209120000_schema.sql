-- W09 · Esquema inicial. Fuente: docs/DATA_MODEL.md ("Esquema inicial").
-- Unidades geométricas en milímetros. RLS, grants y disparadores van en migraciones posteriores.
-- Excepciones a "id, org_id, created_at" (ver supabase/README.md): membership (PK compuesta),
-- source_allowlist (PK compuesta), budget (PK org_id), cost_ledger y agent_action_log (id bigint).

-- ── Roles de base de datos ───────────────────────────────────
-- En Supabase anon, authenticated y service_role ya existen; se crean solo si faltan (pruebas).
-- agent_role: sin login, sin superusuario, sin BYPASSRLS. El login del servicio arquiagent-mcp
-- se crea fuera de la migración y es miembro de agent_role (ver supabase/README.md).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'agent_role') then
    create role agent_role nologin noinherit;
  end if;
end
$$;

-- Supabase (local y nube) no da superusuario al rol que corre migraciones, y desde Postgres 16
-- solo un superusuario puede escribir SUPERUSER/BYPASSRLS en ALTER ROLE, incluso para quitarlos
-- (SQLSTATE 42501). En vez de ALTER ROLE, se verifica que agent_role no tenga atributos peligrosos.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'agent_role'
      and (rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)
  ) then
    raise exception 'agent_role tiene atributos peligrosos (superuser, bypassrls, createdb, createrole o replication)';
  end if;
end
$$;

-- ── Identidad ────────────────────────────────────────────────
create table org (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create type member_role as enum ('admin', 'operator', 'architect', 'viewer');

create table membership (
  org_id uuid not null references org on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role member_role not null,
  display_name text,
  primary key (org_id, user_id)
);

create index membership_user_idx on membership (user_id);

-- ── Proyectos y revisiones ───────────────────────────────────
create type project_phase as enum ('plano', 'levantamiento', 'maqueta', 'render', 'entregado');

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
  check (jsonb_typeof(settings) = 'object')
);

create index project_org_idx on project (org_id);

create type revision_kind as enum ('plan', 'survey', 'scene');
create type revision_status as enum ('draft', 'ready', 'approved');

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
  unique (project_id, kind, seq),
  check (seq > 0),
  check (jsonb_typeof(doc) = 'object'),
  check (jsonb_typeof(ops) = 'array'),
  check (jsonb_typeof(based_on) = 'object'),
  check (status <> 'approved' or (approved_by is not null and approved_at is not null))
);

create index revision_project_kind_idx on revision (project_id, kind);

-- ── Tinta, intenciones y propuestas ─────────────────────────
create table stroke (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  surface text not null,                      -- 'plan' | 'section:<id>' | 'scene_view:<id>'
  points jsonb not null,                      -- [[x,y,presión,inclinación,t],…] en mm
  tool text not null default 'pen',
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(points) = 'array')
);

create index stroke_project_idx on stroke (project_id, surface);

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

create index intent_project_idx on intent (project_id);

create type proposal_status as enum ('pending', 'accepted', 'edited', 'rejected', 'superseded');

create table proposal (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  project_id uuid not null references project on delete cascade,
  revision_id uuid not null references revision,   -- revisión sobre la que se propone
  intent_id uuid references intent,
  source text not null,                       -- 'realtime' | 'agent:<nombre>'
  ops jsonb not null default '[]',
  question jsonb,                             -- { text, options[] } si pregunta
  reading text,                               -- texto manuscrito que entendió
  confidence real,
  status proposal_status not null default 'pending',
  final_ops jsonb,                            -- lo que se aplicó tras editar
  resulting_revision_id uuid references revision,
  model text, latency_ms int, cost_usd numeric(10,5),
  decided_by uuid references auth.users,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (confidence is null or (confidence >= 0 and confidence <= 1)),
  check (cost_usd is null or cost_usd >= 0),
  check (jsonb_typeof(ops) = 'array'),
  check (source <> '')
);

create index proposal_project_status_idx on proposal (project_id, status);
create index proposal_revision_idx on proposal (revision_id);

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
  created_at timestamptz not null default now(),
  check (kind in ('texture', 'hdri', 'model', 'datasheet', 'photo')),
  check (length(btrim(license)) > 0),
  check (sha256 ~ '^[0-9a-f]{64}$'),
  -- La ruta del archivo empieza por la organización del asset (evita cruce entre organizaciones).
  check (
    storage_path ~ ('^' || org_id::text || '/([^/]+/)*[^/]+$')
    and storage_path !~ '(^|/)\.\.?(/|$)'
  )
);

create index asset_org_kind_idx on asset (org_id, kind);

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
  created_at timestamptz not null default now(),
  check (status in ('draft', 'confirmed')),
  check (status <> 'confirmed' or confirmed_by is not null),
  check (jsonb_typeof(requirements) = 'array')
);

create index catalog_item_org_idx on catalog_item (org_id, category);

create table source_allowlist (
  org_id uuid not null references org on delete cascade,
  domain text not null,
  purpose text,                               -- 'catalog' | 'assets'
  primary key (org_id, domain),
  check (purpose is null or purpose in ('catalog', 'assets'))
);

-- ── Trabajos, agentes y render ──────────────────────────────
create type job_status as enum ('queued', 'running', 'done', 'failed', 'cancelled');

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
  finished_at timestamptz,
  check (attempts >= 0),
  check (max_attempts >= 1)
);

create index job_queue_idx on job (type, status, created_at);
create index job_project_idx on job (project_id);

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
  finished_at timestamptz,
  check (cost_usd is null or cost_usd >= 0)
);

create index agent_task_project_status_idx on agent_task (project_id, status);

create table agent_action_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references org,
  agent text not null, tool text not null,
  args jsonb, result_summary text,
  at timestamptz not null default now()
);

create index agent_action_log_org_idx on agent_action_log (org_id, at);

create table render_batch (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references org,
  scheduled_at timestamptz not null,
  cap_usd numeric(8,2) not null,
  status job_status not null default 'queued',
  provider text not null default 'runpod',
  gpu_type text,
  total_cost_usd numeric(10,4) default 0,
  started_at timestamptz, finished_at timestamptz,
  created_at timestamptz not null default now(),
  check (cap_usd >= 0),
  check (total_cost_usd is null or total_cost_usd >= 0)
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
  created_at timestamptz not null default now(),
  check (quality in ('borrador', 'final', 'alta')),
  check (status in ('draft', 'estimated', 'queued', 'running', 'done', 'failed', 'stale', 'cancelled')),
  check (est_cost_usd is null or est_cost_usd >= 0),
  check (real_cost_usd is null or real_cost_usd >= 0)
);

create index render_job_project_idx on render_job (project_id);
create index render_job_scene_idx on render_job (scene_revision_id);
create index render_job_batch_idx on render_job (batch_id);

-- ── Costos ──────────────────────────────────────────────────
create table cost_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references org,
  project_id uuid references project,
  source text not null,                       -- 'llm' | 'stt' | 'scrape' | 'gpu'
  provider text, ref text,
  usd numeric(10,5) not null,
  at timestamptz not null default now(),
  check (source in ('llm', 'stt', 'scrape', 'gpu')),
  check (usd >= 0)
);

create index cost_ledger_org_idx on cost_ledger (org_id, at);

create table budget (
  org_id uuid primary key references org,
  monthly_cap_usd numeric(8,2) not null default 150,
  batch_cap_usd numeric(8,2) not null default 10,
  llm_monthly_cap_usd numeric(8,2) not null default 60,
  check (monthly_cap_usd >= 0 and batch_cap_usd >= 0 and llm_monthly_cap_usd >= 0)
);
