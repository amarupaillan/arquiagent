-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
-- SOLO AGREGA. Proyectos: carpetas que juntan planos y guardan los documentos del local. Los planos
-- de siempre quedan sueltos, como están.
-- No borra ni cambia planos, versiones, personas ni archivos; al final lo comprueba solo.
--
-- PARA APLICAR: pegar este archivo entero en el SQL Editor de Supabase y tocar Run.
-- Es todo o nada: si algo falla, la base queda exactamente como estaba. Se puede pegar de nuevo: lo que
-- ya está aplicado se salta.

begin;

do $check$
declare
  v_missing text;
  v_other text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'Esta base no es la de ArquiAgent. No se cambió nada.';
  end if;
  select string_agg(needed, ', ' order by needed) into v_missing
  from unnest(array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000', '20261222160000', '20261222170000', '20261223120000', '20261223150000']) as needed
  where needed not in (select version from supabase_migrations.schema_migrations);
  if v_missing is not null then
    raise exception 'Faltan cambios anteriores (%): se pega primero proveedores-aplicar.sql. No se cambió nada.', v_missing;
  end if;
  select string_agg(version, ', ' order by version) into v_other
  from supabase_migrations.schema_migrations
  where version > '20261223150000' and version not in ('20261226120000');
  if v_other is not null then
    raise exception 'La base ya tiene cambios que este archivo no conoce (%). No se cambió nada.', v_other;
  end if;
  perform set_config('arquiagent.before', (select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text), true);
end
$check$;

-- ════ 20261226120000_folders.sql ════
do $arq_run$
declare
  v_sql text := $arq$-- Proyectos con carpetas (docs/partes/proyectos-y-zonas.md, etapa 1).
--
-- En la base, `project` es un plano (D51). Lo que en pantalla se llama "Proyecto" es `folder`: agrupa
-- planos y guarda los documentos del local. Un plano sin `folder_id` es un plano suelto, como siempre.
-- Solo agrega: dos tablas, una columna que puede ir vacía y un bucket privado.
--
-- Bloqueo breve sobre public.project y auth.users. Si la app está ocupada, falla sin dejar nada a medias.

set local lock_timeout = '5s';

create table public.folder (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org,
  name text not null check (length(btrim(name)) between 1 and 200),
  about text check (length(about) <= 2000),
  -- La ve la gente en la ficha. No se le manda a la IA (D36, D48).
  location text check (length(location) <= 300),
  kind text not null default 'kitchen' check (kind in ('kitchen')),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  trashed_at timestamptz,
  trashed_by uuid references auth.users on delete set null,
  unique (id, org_id)
);

comment on table public.folder is 'El "Proyecto" de la pantalla: planos y documentos de un mismo local.';

create index folder_org_idx on public.folder (org_id);
create index folder_created_by_idx on public.folder (created_by);
create index folder_trashed_by_idx on public.folder (trashed_by);

alter table public.project add column folder_id uuid;
-- Con la organización en la llave, un plano no puede entrar a la carpeta de otra.
alter table public.project
  add constraint project_folder_fk foreign key (folder_id, org_id)
  references public.folder (id, org_id) on delete set null (folder_id);
create index project_folder_idx on public.project (folder_id) where folder_id is not null;

comment on column public.project.folder_id is 'El proyecto donde está el plano. null: plano suelto.';

create table public.folder_document (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org,
  folder_id uuid not null,
  class text not null
    check (class in ('plan_source', 'equipment_sheet', 'section', 'installation', 'catalog', 'photo')),
  name text not null check (length(btrim(name)) between 1 and 255),
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint not null check (size_bytes > 0),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  -- Se quita de la lista; el archivo se queda (los originales no se borran).
  removed_at timestamptz,
  foreign key (folder_id, org_id) references public.folder (id, org_id) on delete cascade,
  -- El archivo está en la carpeta de su organización y de su proyecto.
  check (
    storage_path ~ ('^' || org_id::text || '/' || folder_id::text || '/[^/]+$')
    and storage_path !~ '(^|/)\.\.?(/|$)'
  )
);

create index folder_document_folder_idx on public.folder_document (folder_id, class);
create index folder_document_org_idx on public.folder_document (org_id);
create index folder_document_created_by_idx on public.folder_document (created_by);

-- ── Papelera del proyecto ────────────────────────────────────
-- La fecha y la persona las pone la base. Mandarlo a la papelera y recuperarlo es de operator y admin.
create function private.guard_folder_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.trashed_at is not distinct from old.trashed_at then
    new.trashed_by := case when new.trashed_at is null then null else old.trashed_by end;
    return new;
  end if;
  if auth.uid() is not null and not private.has_role(old.org_id, array['operator', 'admin']) then
    raise exception 'solo el operador o el dueño manda un proyecto a la papelera o lo recupera (%)', old.id
      using errcode = '42501';
  end if;
  if new.trashed_at is null then
    new.trashed_by := null;
  elsif old.trashed_at is null then
    new.trashed_at := now();
    new.trashed_by := auth.uid();
  else
    new.trashed_at := old.trashed_at;
    new.trashed_by := old.trashed_by;
  end if;
  return new;
end
$$;

revoke all on function private.guard_folder_update() from public, anon, authenticated, service_role;

create trigger folder_guard_update
  before update on public.folder
  for each row execute function private.guard_folder_update();

-- ── El arquitecto puede mover planos ─────────────────────────
create or replace function private.guard_architect_project_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if private.has_role(old.org_id, array['architect'])
     and not private.has_role(old.org_id, array['operator', 'admin'])
     and (to_jsonb(new) - array['settings', 'trashed_at', 'folder_id'])
         is distinct from (to_jsonb(old) - array['settings', 'trashed_at', 'folder_id']) then
    raise exception 'el arquitecto solo puede cambiar project.settings, la carpeta y la papelera (proyecto %)', old.id
      using errcode = '42501';
  end if;
  return new;
end
$$;

grant insert (folder_id), update (folder_id) on public.project to authenticated;

-- ── Permisos ─────────────────────────────────────────────────
alter table public.folder enable row level security;
alter table public.folder_document enable row level security;
revoke all on public.folder, public.folder_document from anon, authenticated, agent_role;
grant select, insert, update, delete on public.folder, public.folder_document to service_role;

grant select on public.folder, public.folder_document to authenticated;
grant insert (id, org_id, name, about, location, kind) on public.folder to authenticated;
grant update (name, about, location, trashed_at) on public.folder to authenticated;
grant insert (id, org_id, folder_id, class, name, storage_path, sha256, size_bytes)
  on public.folder_document to authenticated;
grant update (class, name, removed_at) on public.folder_document to authenticated;

create policy folder_select on public.folder
  for select to authenticated using (private.is_member(org_id));
create policy folder_insert on public.folder
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));
create policy folder_update on public.folder
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'operator', 'admin']))
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

create policy folder_document_select on public.folder_document
  for select to authenticated using (private.is_member(org_id));
create policy folder_document_insert on public.folder_document
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));
create policy folder_document_update on public.folder_document
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'operator', 'admin']))
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

-- ── Archivos ─────────────────────────────────────────────────
-- Privado, hasta 50 MB por archivo. Rutas "<org>/<proyecto>/<archivo>".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 52428800,
  array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml',
    'application/dxf', 'application/x-dxf', 'image/vnd.dxf',
    'application/acad', 'application/x-acad', 'application/x-dwg', 'image/vnd.dwg',
    'model/vnd.dwfx+xps', 'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy storage_read_documents on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and private.is_member(private.storage_org(name)));
create policy storage_insert_documents on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect', 'operator', 'admin'])
  );$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261226120000') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('20261226120000', 'folders', array[v_sql]);
end
$arq_run$;

do $check$
declare
  v_open text;
begin
  if (select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text) <> current_setting('arquiagent.before') then
    raise exception 'Cambió la cantidad de planos, personas o archivos. No se guardó nada: vuelve a intentarlo.';
  end if;
  select string_agg(oid::regclass::text, ', ') into v_open
  from pg_catalog.pg_class
  where relkind = 'r' and not relrowsecurity
    and relnamespace::regnamespace::text in ('public', 'private', 'levanta');
  if v_open is not null then
    raise exception 'Quedaron tablas sin protección: %. No se guardó nada.', v_open;
  end if;
end
$check$;

commit;

select 'LISTO: ' || count(*) || ' migraciones aplicadas' as resultado
from supabase_migrations.schema_migrations;
