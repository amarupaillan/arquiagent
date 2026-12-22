-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
-- PARA APLICAR: pegar este archivo entero en el SQL Editor de Supabase y tocar Run, una vez.
-- Es todo o nada: si algo falla, la base queda exactamente como estaba.
-- No borra ni cambia planos, versiones, personas ni archivos; al final lo comprueba solo.

begin;

do $check$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null
     or (select array_agg(version order by version) from supabase_migrations.schema_migrations)
        is distinct from array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127'] then
    raise exception 'La base no está como se esperaba: puede que este paquete ya esté aplicado. No se cambió nada.';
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

-- ════ 20261222100000_levanta_schema.sql ════
-- Levanta (app de levantamiento en el teléfono) · Esquema propio con las mismas cuentas de ArquiAgent.
-- Diseño: 20-base-de-datos-compartida.md. Solo agrega: no cambia tablas, políticas ni datos existentes.
--
-- Usa de ArquiAgent, sin modificarlos: auth.users, public.org, private.is_member y private.has_role.
-- Quién pertenece a qué organización se decide en un solo lugar: public.membership.
--
-- Este esquema no se ve por la API hasta agregarlo en Settings > API > Exposed schemas. Primero se
-- aplica esta migración y después se expone; al revés, la API queda apuntando a un esquema que no existe.

-- Las referencias toman un bloqueo breve sobre public.org y auth.users. Si la app está ocupada, esta
-- migración falla y se repite; no deja a nadie esperando.
set local lock_timeout = '5s';

create schema levanta;
grant usage on schema levanta to authenticated;

-- ── Pieza ────────────────────────────────────────────────────
-- El id lo crea el teléfono: sin señal ya existe, y reintentar el envío no la duplica.
-- project_name es texto a propósito: dos teléfonos sin señal que escriben el mismo nombre coinciden solos.
create table levanta.survey (
  id uuid primary key,
  org_id uuid not null references public.org,
  name text,
  project_name text,
  surveyed_on date,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  -- Borrada: queda solo el id, para que el otro teléfono se entere y no la vuelva a subir.
  deleted_at timestamptz,
  unique (id, org_id),
  check (deleted_at is not null or (name is not null and length(btrim(name)) between 1 and 80)),
  check (length(project_name) <= 80)
);

create index survey_org_idx on levanta.survey (org_id, created_at);
create index survey_created_by_idx on levanta.survey (created_by);

-- ── Versión de lo medido ─────────────────────────────────────
-- No se cambia: cada envío es una versión nueva. Si dos teléfonos siguen desde la misma, el segundo
-- choca con unique (survey_id, seq), se entera y no pisa nada.
create table levanta.survey_version (
  id uuid primary key,
  org_id uuid not null,
  survey_id uuid not null,
  seq int not null check (seq > 0),
  schema_version smallint not null default 1 check (schema_version > 0),
  piece jsonb not null,        -- lo editable: mapa, medidas, puertas. Solo lo entiende Levanta
  result jsonb,                -- lo resuelto, en mm: es lo único que lee ArquiAgent
  measured_at timestamptz not null,  -- reloj del teléfono
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (survey_id, seq),
  unique (id, org_id),
  foreign key (survey_id, org_id) references levanta.survey (id, org_id) on delete cascade,
  check (jsonb_typeof(piece) = 'object' and octet_length(piece::text) <= 524288),
  check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 262144)
);

create index survey_version_created_by_idx on levanta.survey_version (created_by);

-- ── Borrar ───────────────────────────────────────────────────
-- La persona solo marca deleted_at. La base borra lo medido y los nombres en el mismo paso.
create function levanta.purge_deleted_survey()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from levanta.survey_version v where v.survey_id = new.id;
  new.deleted_at := now();
  new.name := null;
  new.project_name := null;
  new.surveyed_on := null;
  return new;
end
$$;

create trigger survey_purge_deleted
  before update on levanta.survey
  for each row
  when (new.deleted_at is not null)
  execute function levanta.purge_deleted_survey();

-- Una versión entra solo a una pieza viva, y con el número que sigue. Corre antes que las políticas, por
-- eso revisa primero el permiso: a quien no es de la organización no le dice si la pieza existe.
--   42501  no tienes permiso
--   23503  la pieza no existe o fue borrada
--   23505  ese número ya está: otro teléfono subió antes (lo responde unique (survey_id, seq))
--   23514  el número se salta uno
-- El bloqueo ordena los dos casos cuando un teléfono borra justo mientras el otro sube.
create function levanta.guard_new_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last int;
begin
  if auth.uid() is not null
     and not private.has_role(new.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para subir a esta organización' using errcode = '42501';
  end if;
  perform 1 from levanta.survey s
  where s.id = new.survey_id and s.org_id = new.org_id and s.deleted_at is null
  for share;
  if not found then
    raise exception 'la pieza % no existe o fue borrada', new.survey_id using errcode = '23503';
  end if;
  select coalesce(max(v.seq), 0) into v_last
  from levanta.survey_version v where v.survey_id = new.survey_id;
  if new.seq > v_last + 1 then
    raise exception 'la versión % se salta un número: la última es %', new.seq, v_last
      using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger survey_version_guard_new
  before insert on levanta.survey_version
  for each row execute function levanta.guard_new_version();

revoke all on all functions in schema levanta from public, anon, authenticated, service_role;

-- ── Permisos ─────────────────────────────────────────────────
-- Un esquema nuevo no le da nada a nadie. Se concede solo a authenticated: sin anon, sin agentes y sin
-- service_role. El autor lo pone la base: no hay permiso para escribir created_by.
alter table levanta.survey enable row level security;
alter table levanta.survey_version enable row level security;

grant select on levanta.survey, levanta.survey_version to authenticated;
grant insert (id, org_id, name, project_name, surveyed_on) on levanta.survey to authenticated;
grant update (name, project_name, surveyed_on, deleted_at) on levanta.survey to authenticated;
grant insert (id, org_id, survey_id, seq, schema_version, piece, result, measured_at)
  on levanta.survey_version to authenticated;

create policy survey_select on levanta.survey
  for select to authenticated
  using (private.is_member(org_id));

create policy survey_insert on levanta.survey
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy survey_update on levanta.survey
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']) and deleted_at is null)
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy survey_version_select on levanta.survey_version
  for select to authenticated
  using (private.is_member(org_id));

create policy survey_version_insert on levanta.survey_version
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222100000', 'levanta_schema', array[$arq$-- Levanta (app de levantamiento en el teléfono) · Esquema propio con las mismas cuentas de ArquiAgent.
-- Diseño: 20-base-de-datos-compartida.md. Solo agrega: no cambia tablas, políticas ni datos existentes.
--
-- Usa de ArquiAgent, sin modificarlos: auth.users, public.org, private.is_member y private.has_role.
-- Quién pertenece a qué organización se decide en un solo lugar: public.membership.
--
-- Este esquema no se ve por la API hasta agregarlo en Settings > API > Exposed schemas. Primero se
-- aplica esta migración y después se expone; al revés, la API queda apuntando a un esquema que no existe.

-- Las referencias toman un bloqueo breve sobre public.org y auth.users. Si la app está ocupada, esta
-- migración falla y se repite; no deja a nadie esperando.
set local lock_timeout = '5s';

create schema levanta;
grant usage on schema levanta to authenticated;

-- ── Pieza ────────────────────────────────────────────────────
-- El id lo crea el teléfono: sin señal ya existe, y reintentar el envío no la duplica.
-- project_name es texto a propósito: dos teléfonos sin señal que escriben el mismo nombre coinciden solos.
create table levanta.survey (
  id uuid primary key,
  org_id uuid not null references public.org,
  name text,
  project_name text,
  surveyed_on date,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  -- Borrada: queda solo el id, para que el otro teléfono se entere y no la vuelva a subir.
  deleted_at timestamptz,
  unique (id, org_id),
  check (deleted_at is not null or (name is not null and length(btrim(name)) between 1 and 80)),
  check (length(project_name) <= 80)
);

create index survey_org_idx on levanta.survey (org_id, created_at);
create index survey_created_by_idx on levanta.survey (created_by);

-- ── Versión de lo medido ─────────────────────────────────────
-- No se cambia: cada envío es una versión nueva. Si dos teléfonos siguen desde la misma, el segundo
-- choca con unique (survey_id, seq), se entera y no pisa nada.
create table levanta.survey_version (
  id uuid primary key,
  org_id uuid not null,
  survey_id uuid not null,
  seq int not null check (seq > 0),
  schema_version smallint not null default 1 check (schema_version > 0),
  piece jsonb not null,        -- lo editable: mapa, medidas, puertas. Solo lo entiende Levanta
  result jsonb,                -- lo resuelto, en mm: es lo único que lee ArquiAgent
  measured_at timestamptz not null,  -- reloj del teléfono
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (survey_id, seq),
  unique (id, org_id),
  foreign key (survey_id, org_id) references levanta.survey (id, org_id) on delete cascade,
  check (jsonb_typeof(piece) = 'object' and octet_length(piece::text) <= 524288),
  check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 262144)
);

create index survey_version_created_by_idx on levanta.survey_version (created_by);

-- ── Borrar ───────────────────────────────────────────────────
-- La persona solo marca deleted_at. La base borra lo medido y los nombres en el mismo paso.
create function levanta.purge_deleted_survey()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from levanta.survey_version v where v.survey_id = new.id;
  new.deleted_at := now();
  new.name := null;
  new.project_name := null;
  new.surveyed_on := null;
  return new;
end
$$;

create trigger survey_purge_deleted
  before update on levanta.survey
  for each row
  when (new.deleted_at is not null)
  execute function levanta.purge_deleted_survey();

-- Una versión entra solo a una pieza viva, y con el número que sigue. Corre antes que las políticas, por
-- eso revisa primero el permiso: a quien no es de la organización no le dice si la pieza existe.
--   42501  no tienes permiso
--   23503  la pieza no existe o fue borrada
--   23505  ese número ya está: otro teléfono subió antes (lo responde unique (survey_id, seq))
--   23514  el número se salta uno
-- El bloqueo ordena los dos casos cuando un teléfono borra justo mientras el otro sube.
create function levanta.guard_new_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last int;
begin
  if auth.uid() is not null
     and not private.has_role(new.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para subir a esta organización' using errcode = '42501';
  end if;
  perform 1 from levanta.survey s
  where s.id = new.survey_id and s.org_id = new.org_id and s.deleted_at is null
  for share;
  if not found then
    raise exception 'la pieza % no existe o fue borrada', new.survey_id using errcode = '23503';
  end if;
  select coalesce(max(v.seq), 0) into v_last
  from levanta.survey_version v where v.survey_id = new.survey_id;
  if new.seq > v_last + 1 then
    raise exception 'la versión % se salta un número: la última es %', new.seq, v_last
      using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger survey_version_guard_new
  before insert on levanta.survey_version
  for each row execute function levanta.guard_new_version();

revoke all on all functions in schema levanta from public, anon, authenticated, service_role;

-- ── Permisos ─────────────────────────────────────────────────
-- Un esquema nuevo no le da nada a nadie. Se concede solo a authenticated: sin anon, sin agentes y sin
-- service_role. El autor lo pone la base: no hay permiso para escribir created_by.
alter table levanta.survey enable row level security;
alter table levanta.survey_version enable row level security;

grant select on levanta.survey, levanta.survey_version to authenticated;
grant insert (id, org_id, name, project_name, surveyed_on) on levanta.survey to authenticated;
grant update (name, project_name, surveyed_on, deleted_at) on levanta.survey to authenticated;
grant insert (id, org_id, survey_id, seq, schema_version, piece, result, measured_at)
  on levanta.survey_version to authenticated;

create policy survey_select on levanta.survey
  for select to authenticated
  using (private.is_member(org_id));

create policy survey_insert on levanta.survey
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy survey_update on levanta.survey
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']) and deleted_at is null)
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy survey_version_select on levanta.survey_version
  for select to authenticated
  using (private.is_member(org_id));

create policy survey_version_insert on levanta.survey_version
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));$arq$]);

-- ════ 20261222100100_levanta_plan_link.sql ════
-- Levanta · Qué plano de ArquiAgent salió de qué versión de un levantamiento.
-- Diseño: 20-base-de-datos-compartida.md. Solo agrega; no cambia project ni revision.
--
-- El plano nace como cualquier otro (project + revision 'draft', con la sesión de la persona) y es una
-- copia: borrar la pieza en Levanta borra el enlace, nunca el plano.

-- Bloqueo breve sobre public.project y public.revision, por las referencias.
set local lock_timeout = '5s';

create table levanta.plan_link (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  survey_version_id uuid not null,
  project_id uuid not null references public.project on delete cascade,
  revision_id uuid not null references public.revision on delete cascade,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (survey_version_id),   -- traer dos veces la misma versión no hace dos planos
  foreign key (survey_version_id, org_id)
    references levanta.survey_version (id, org_id) on delete cascade
);

create index plan_link_project_idx on levanta.plan_link (project_id);
create index plan_link_revision_idx on levanta.plan_link (revision_id);
create index plan_link_created_by_idx on levanta.plan_link (created_by);

alter table levanta.plan_link enable row level security;

grant select on levanta.plan_link to authenticated;
grant insert (org_id, survey_version_id, project_id, revision_id)
  on levanta.plan_link to authenticated;

create policy plan_link_select on levanta.plan_link
  for select to authenticated
  using (private.is_member(org_id));

-- La versión es de la misma organización por la referencia compuesta; el plano, por esta consulta.
create policy plan_link_insert on levanta.plan_link
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and exists (
      select 1 from public.revision r
      where r.id = plan_link.revision_id
        and r.project_id = plan_link.project_id
        and r.org_id = plan_link.org_id
        and r.kind = 'plan'
    )
  );

-- ── Traer de Levanta ─────────────────────────────────────────
-- Plano y enlace en un solo paso. Por separado, un corte a la mitad dejaría un plano repetido, y un
-- proyecto con revisiones no se puede borrar. Si la versión ya se trajo, devuelve el mismo proyecto.
-- security invoker: corre con los permisos de la persona y pasa por las mismas políticas que la app.
create function levanta.import_plan(p_survey_version uuid, p_name text, p_doc jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_project uuid;
  v_revision uuid;
begin
  select l.project_id into v_project
  from levanta.plan_link l where l.survey_version_id = p_survey_version;
  if found then
    return v_project;
  end if;

  select v.org_id into v_org from levanta.survey_version v where v.id = p_survey_version;
  if not found then
    raise exception 'la versión % no existe o fue borrada', p_survey_version using errcode = '23503';
  end if;

  insert into public.project (org_id, name, created_by)
  values (v_org, p_name, auth.uid()) returning id into v_project;
  insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
  values (v_org, v_project, 'plan', 1, p_doc, auth.uid()) returning id into v_revision;
  insert into levanta.plan_link (org_id, survey_version_id, project_id, revision_id)
  values (v_org, p_survey_version, v_project, v_revision);
  return v_project;
end
$$;

revoke all on function levanta.import_plan(uuid, text, jsonb) from public, anon, service_role;
grant execute on function levanta.import_plan(uuid, text, jsonb) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222100100', 'levanta_plan_link', array[$arq$-- Levanta · Qué plano de ArquiAgent salió de qué versión de un levantamiento.
-- Diseño: 20-base-de-datos-compartida.md. Solo agrega; no cambia project ni revision.
--
-- El plano nace como cualquier otro (project + revision 'draft', con la sesión de la persona) y es una
-- copia: borrar la pieza en Levanta borra el enlace, nunca el plano.

-- Bloqueo breve sobre public.project y public.revision, por las referencias.
set local lock_timeout = '5s';

create table levanta.plan_link (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  survey_version_id uuid not null,
  project_id uuid not null references public.project on delete cascade,
  revision_id uuid not null references public.revision on delete cascade,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (survey_version_id),   -- traer dos veces la misma versión no hace dos planos
  foreign key (survey_version_id, org_id)
    references levanta.survey_version (id, org_id) on delete cascade
);

create index plan_link_project_idx on levanta.plan_link (project_id);
create index plan_link_revision_idx on levanta.plan_link (revision_id);
create index plan_link_created_by_idx on levanta.plan_link (created_by);

alter table levanta.plan_link enable row level security;

grant select on levanta.plan_link to authenticated;
grant insert (org_id, survey_version_id, project_id, revision_id)
  on levanta.plan_link to authenticated;

create policy plan_link_select on levanta.plan_link
  for select to authenticated
  using (private.is_member(org_id));

-- La versión es de la misma organización por la referencia compuesta; el plano, por esta consulta.
create policy plan_link_insert on levanta.plan_link
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and exists (
      select 1 from public.revision r
      where r.id = plan_link.revision_id
        and r.project_id = plan_link.project_id
        and r.org_id = plan_link.org_id
        and r.kind = 'plan'
    )
  );

-- ── Traer de Levanta ─────────────────────────────────────────
-- Plano y enlace en un solo paso. Por separado, un corte a la mitad dejaría un plano repetido, y un
-- proyecto con revisiones no se puede borrar. Si la versión ya se trajo, devuelve el mismo proyecto.
-- security invoker: corre con los permisos de la persona y pasa por las mismas políticas que la app.
create function levanta.import_plan(p_survey_version uuid, p_name text, p_doc jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_project uuid;
  v_revision uuid;
begin
  select l.project_id into v_project
  from levanta.plan_link l where l.survey_version_id = p_survey_version;
  if found then
    return v_project;
  end if;

  select v.org_id into v_org from levanta.survey_version v where v.id = p_survey_version;
  if not found then
    raise exception 'la versión % no existe o fue borrada', p_survey_version using errcode = '23503';
  end if;

  insert into public.project (org_id, name, created_by)
  values (v_org, p_name, auth.uid()) returning id into v_project;
  insert into public.revision (org_id, project_id, kind, seq, doc, created_by)
  values (v_org, v_project, 'plan', 1, p_doc, auth.uid()) returning id into v_revision;
  insert into levanta.plan_link (org_id, survey_version_id, project_id, revision_id)
  values (v_org, p_survey_version, v_project, v_revision);
  return v_project;
end
$$;

revoke all on function levanta.import_plan(uuid, text, jsonb) from public, anon, service_role;
grant execute on function levanta.import_plan(uuid, text, jsonb) to authenticated;$arq$]);

-- ════ 20261222100200_levanta_storage.sql ════
-- Levanta · Bucket privado para fotos, escaneos y archivos del plano.
-- Diseño: 20-base-de-datos-compartida.md. No cambia los buckets ni las políticas de ArquiAgent: cada
-- política de aquí exige bucket_id = 'levanta'.
--
-- Ruta: "<org_uuid>/<survey_uuid>/<archivo>". Sin ALTER TABLE sobre storage.* (docs/LEARNINGS.md).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'levanta',
  'levanta',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/heic',
    'application/pdf',
    'application/dxf',
    'image/vnd.dxf',
    'model/obj',
    'model/vnd.usdz+zip'
  ]
);

-- Borrar una pieza borra sus archivos, a diferencia de ArquiAgent, donde los objetos no se borran.
-- El permiso DELETE de authenticated sobre storage.objects ya viene con Supabase; lo que lo abre es la
-- política, y solo para este bucket.

create policy levanta_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'levanta' and private.is_member(private.storage_org(name)));

-- Quién puede subir y dónde: exactamente tres segmentos, para que borrar la carpeta de la pieza los
-- encuentre todos, y dentro de una pieza viva. Es una función y no una consulta en la política porque
-- Postgres junta las políticas de todos los buckets: con la consulta directa, subir un croquis en
-- ArquiAgent pasaría a depender de los permisos sobre levanta.survey. Va en private, que la API no expone.
create function private.levanta_can_add_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.valid_storage_name(p_name)
    and p_name ~ '^[^/]+/[^/]+/[^/]+$'
    and private.has_role(private.storage_org(p_name), array['architect', 'admin'])
    and exists (
      select 1 from levanta.survey s
      where s.id::text = split_part(p_name, '/', 2)
        and s.org_id = private.storage_org(p_name)
        and s.deleted_at is null
    )
$$;

revoke all on function private.levanta_can_add_file(text) from public, anon, service_role;
grant execute on function private.levanta_can_add_file(text) to authenticated;

create policy levanta_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'levanta' and private.levanta_can_add_file(name));

create policy levanta_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'levanta'
    and private.has_role(private.storage_org(name), array['architect', 'admin'])
  );

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222100200', 'levanta_storage', array[$arq$-- Levanta · Bucket privado para fotos, escaneos y archivos del plano.
-- Diseño: 20-base-de-datos-compartida.md. No cambia los buckets ni las políticas de ArquiAgent: cada
-- política de aquí exige bucket_id = 'levanta'.
--
-- Ruta: "<org_uuid>/<survey_uuid>/<archivo>". Sin ALTER TABLE sobre storage.* (docs/LEARNINGS.md).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'levanta',
  'levanta',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/heic',
    'application/pdf',
    'application/dxf',
    'image/vnd.dxf',
    'model/obj',
    'model/vnd.usdz+zip'
  ]
);

-- Borrar una pieza borra sus archivos, a diferencia de ArquiAgent, donde los objetos no se borran.
-- El permiso DELETE de authenticated sobre storage.objects ya viene con Supabase; lo que lo abre es la
-- política, y solo para este bucket.

create policy levanta_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'levanta' and private.is_member(private.storage_org(name)));

-- Quién puede subir y dónde: exactamente tres segmentos, para que borrar la carpeta de la pieza los
-- encuentre todos, y dentro de una pieza viva. Es una función y no una consulta en la política porque
-- Postgres junta las políticas de todos los buckets: con la consulta directa, subir un croquis en
-- ArquiAgent pasaría a depender de los permisos sobre levanta.survey. Va en private, que la API no expone.
create function private.levanta_can_add_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.valid_storage_name(p_name)
    and p_name ~ '^[^/]+/[^/]+/[^/]+$'
    and private.has_role(private.storage_org(p_name), array['architect', 'admin'])
    and exists (
      select 1 from levanta.survey s
      where s.id::text = split_part(p_name, '/', 2)
        and s.org_id = private.storage_org(p_name)
        and s.deleted_at is null
    )
$$;

revoke all on function private.levanta_can_add_file(text) from public, anon, service_role;
grant execute on function private.levanta_can_add_file(text) to authenticated;

create policy levanta_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'levanta' and private.levanta_can_add_file(name));

create policy levanta_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'levanta'
    and private.has_role(private.storage_org(name), array['architect', 'admin'])
  );$arq$]);

-- ════ 20261222110000_library.sql ════
-- Librería de equipos, muebles y lámparas, y su buscador. Encargo: docs/partes/libreria-servidor.md.
-- Migración nueva: amplía `asset` y `catalog_item` (W09) y no edita las anteriores.
-- Independiente de las migraciones de Levanta (20261222100000 a 100200): no comparten tablas, buckets
-- ni nombres de políticas, y pueden aplicarse en cualquier orden.

-- Bloqueo breve sobre tablas en uso: si la app está ocupada, falla y se repite.
set local lock_timeout = '5s';

-- ── 1. De dónde viene un archivo ─────────────────────────────
-- Página donde el sitio dice qué se puede hacer con lo que publica.
alter table public.asset
  add column license_url text check (license_url ~ '^https://' and length(license_url) <= 2048),
  add constraint asset_id_org_key unique (id, org_id);

grant insert (license_url), update (license_url) on public.asset to authenticated;

-- ── 2. Producto ──────────────────────────────────────────────
alter table public.catalog_item
  add column name text check (length(btrim(name)) between 1 and 120),
  add column family text not null default 'equipment'
    check (family in ('equipment', 'furniture', 'lighting', 'decoration')),
  add column mount text check (mount in ('floor', 'counter', 'wall', 'ceiling')),
  add column photo_asset_id uuid,
  -- La frase de la página de donde salieron las medidas. Sin ella, las puso una persona.
  add column dims_source text check (length(dims_source) <= 500),
  -- Lo que identifica al producto en su fuente: guardarlo dos veces deja uno solo.
  add column source_key text check (length(source_key) between 1 and 2200),
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add constraint catalog_item_photo_fkey
    foreign key (photo_asset_id, org_id) references public.asset (id, org_id),
  add constraint catalog_item_source_key unique (org_id, source_key),
  -- `not valid`: rige para lo nuevo y no revisa lo que ya estaba.
  add constraint catalog_item_dims_mm check (
    dims_mm is null
    or (
      jsonb_typeof(dims_mm) = 'object'
      and coalesce(jsonb_typeof(dims_mm -> 'w') = 'number' and (dims_mm ->> 'w')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'd') = 'number' and (dims_mm ->> 'd')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'h') = 'number' and (dims_mm ->> 'h')::numeric between 1 and 15000, false)
    )
  ) not valid;

create index catalog_item_photo_idx on public.catalog_item (photo_asset_id);
create index catalog_item_created_by_idx on public.catalog_item (created_by);

-- El autor lo pone la base: no hay permiso para escribir created_by.
grant insert (name, family, mount, photo_asset_id, dims_source, source_key)
  on public.catalog_item to authenticated;
grant update (name, family, mount, photo_asset_id, dims_source)
  on public.catalog_item to authenticated;
grant delete on public.catalog_item to authenticated;

-- El arquitecto guarda lo que elige, siempre como borrador. Confirmarlo sigue igual que en W09.
create policy catalog_item_insert_architect on public.catalog_item
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and status = 'draft'
    and confirmed_by is null
  );

-- Sacar de la librería. Lo ya puesto en un plano conserva su nombre y sus medidas.
create policy catalog_item_delete_draft on public.catalog_item
  for delete to authenticated
  using (
    private.has_role(org_id, array['architect', 'operator', 'admin'])
    and status = 'draft'
  );

-- ── 3. Archivos del producto ─────────────────────────────────
-- D39: la licencia declarada queda por confirmar, así que el arquitecto solo agrega provisionales.
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
  );

create policy storage_insert_library on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect'])
    and split_part(name, '/', 2) = 'library'
  );

-- El tope del código (MODEL_MAX en apps/web/lib/library/store.ts), también para quien suba directo.
update storage.buckets set file_size_limit = 52428800 where id = 'assets';

-- ── 4. Sitios que el buscador puede abrir (D20) ──────────────
-- El arquitecto permite un sitio nuevo con un toque, y lleva la lista de empresas donde se busca: una
-- empresa es un sitio del catálogo con nombre. Puede ponerle nombre y quitarlo, y quitarlo también deja
-- de permitirlo. Los sitios para otra cosa siguen siendo de operator y admin.
alter table public.source_allowlist
  add column name text check (length(btrim(name)) between 1 and 60),
  add constraint source_allowlist_domain
    check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') not valid;

create policy source_allowlist_insert_architect on public.source_allowlist
  for insert to authenticated
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_update_architect on public.source_allowlist
  for update to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog')
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_delete_architect on public.source_allowlist
  for delete to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog');

-- ── 5. Búsquedas ─────────────────────────────────────────────
-- Lo que se encontró, para que al elegir una opción el servidor no dependa de lo que mande la pantalla.
create table public.library_search (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  query text not null check (length(btrim(query)) between 1 and 300),
  candidates jsonb not null default '[]',
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(candidates) = 'array' and octet_length(candidates::text) <= 262144)
);

create index library_search_org_idx on public.library_search (org_id, created_at);
create index library_search_created_by_idx on public.library_search (created_by);

alter table public.library_search enable row level security;
revoke all on public.library_search from anon, authenticated, agent_role;
grant select, insert, update, delete on public.library_search to service_role;
grant select on public.library_search to authenticated;
grant insert (org_id, query, candidates) on public.library_search to authenticated;
grant update (candidates) on public.library_search to authenticated;

create policy library_search_select on public.library_search
  for select to authenticated
  using (private.is_member(org_id));

create policy library_search_insert on public.library_search
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

create policy library_search_update_own on public.library_search
  for update to authenticated
  using (
    created_by = (select auth.uid())
    and private.has_role(org_id, array['architect', 'operator', 'admin'])
  )
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222110000', 'library', array[$arq$-- Librería de equipos, muebles y lámparas, y su buscador. Encargo: docs/partes/libreria-servidor.md.
-- Migración nueva: amplía `asset` y `catalog_item` (W09) y no edita las anteriores.
-- Independiente de las migraciones de Levanta (20261222100000 a 100200): no comparten tablas, buckets
-- ni nombres de políticas, y pueden aplicarse en cualquier orden.

-- Bloqueo breve sobre tablas en uso: si la app está ocupada, falla y se repite.
set local lock_timeout = '5s';

-- ── 1. De dónde viene un archivo ─────────────────────────────
-- Página donde el sitio dice qué se puede hacer con lo que publica.
alter table public.asset
  add column license_url text check (license_url ~ '^https://' and length(license_url) <= 2048),
  add constraint asset_id_org_key unique (id, org_id);

grant insert (license_url), update (license_url) on public.asset to authenticated;

-- ── 2. Producto ──────────────────────────────────────────────
alter table public.catalog_item
  add column name text check (length(btrim(name)) between 1 and 120),
  add column family text not null default 'equipment'
    check (family in ('equipment', 'furniture', 'lighting', 'decoration')),
  add column mount text check (mount in ('floor', 'counter', 'wall', 'ceiling')),
  add column photo_asset_id uuid,
  -- La frase de la página de donde salieron las medidas. Sin ella, las puso una persona.
  add column dims_source text check (length(dims_source) <= 500),
  -- Lo que identifica al producto en su fuente: guardarlo dos veces deja uno solo.
  add column source_key text check (length(source_key) between 1 and 2200),
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add constraint catalog_item_photo_fkey
    foreign key (photo_asset_id, org_id) references public.asset (id, org_id),
  add constraint catalog_item_source_key unique (org_id, source_key),
  -- `not valid`: rige para lo nuevo y no revisa lo que ya estaba.
  add constraint catalog_item_dims_mm check (
    dims_mm is null
    or (
      jsonb_typeof(dims_mm) = 'object'
      and coalesce(jsonb_typeof(dims_mm -> 'w') = 'number' and (dims_mm ->> 'w')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'd') = 'number' and (dims_mm ->> 'd')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'h') = 'number' and (dims_mm ->> 'h')::numeric between 1 and 15000, false)
    )
  ) not valid;

create index catalog_item_photo_idx on public.catalog_item (photo_asset_id);
create index catalog_item_created_by_idx on public.catalog_item (created_by);

-- El autor lo pone la base: no hay permiso para escribir created_by.
grant insert (name, family, mount, photo_asset_id, dims_source, source_key)
  on public.catalog_item to authenticated;
grant update (name, family, mount, photo_asset_id, dims_source)
  on public.catalog_item to authenticated;
grant delete on public.catalog_item to authenticated;

-- El arquitecto guarda lo que elige, siempre como borrador. Confirmarlo sigue igual que en W09.
create policy catalog_item_insert_architect on public.catalog_item
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and status = 'draft'
    and confirmed_by is null
  );

-- Sacar de la librería. Lo ya puesto en un plano conserva su nombre y sus medidas.
create policy catalog_item_delete_draft on public.catalog_item
  for delete to authenticated
  using (
    private.has_role(org_id, array['architect', 'operator', 'admin'])
    and status = 'draft'
  );

-- ── 3. Archivos del producto ─────────────────────────────────
-- D39: la licencia declarada queda por confirmar, así que el arquitecto solo agrega provisionales.
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
  );

create policy storage_insert_library on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect'])
    and split_part(name, '/', 2) = 'library'
  );

-- El tope del código (MODEL_MAX en apps/web/lib/library/store.ts), también para quien suba directo.
update storage.buckets set file_size_limit = 52428800 where id = 'assets';

-- ── 4. Sitios que el buscador puede abrir (D20) ──────────────
-- El arquitecto permite un sitio nuevo con un toque, y lleva la lista de empresas donde se busca: una
-- empresa es un sitio del catálogo con nombre. Puede ponerle nombre y quitarlo, y quitarlo también deja
-- de permitirlo. Los sitios para otra cosa siguen siendo de operator y admin.
alter table public.source_allowlist
  add column name text check (length(btrim(name)) between 1 and 60),
  add constraint source_allowlist_domain
    check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') not valid;

create policy source_allowlist_insert_architect on public.source_allowlist
  for insert to authenticated
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_update_architect on public.source_allowlist
  for update to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog')
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_delete_architect on public.source_allowlist
  for delete to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog');

-- ── 5. Búsquedas ─────────────────────────────────────────────
-- Lo que se encontró, para que al elegir una opción el servidor no dependa de lo que mande la pantalla.
create table public.library_search (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  query text not null check (length(btrim(query)) between 1 and 300),
  candidates jsonb not null default '[]',
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(candidates) = 'array' and octet_length(candidates::text) <= 262144)
);

create index library_search_org_idx on public.library_search (org_id, created_at);
create index library_search_created_by_idx on public.library_search (created_by);

alter table public.library_search enable row level security;
revoke all on public.library_search from anon, authenticated, agent_role;
grant select, insert, update, delete on public.library_search to service_role;
grant select on public.library_search to authenticated;
grant insert (org_id, query, candidates) on public.library_search to authenticated;
grant update (candidates) on public.library_search to authenticated;

create policy library_search_select on public.library_search
  for select to authenticated
  using (private.is_member(org_id));

create policy library_search_insert on public.library_search
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

create policy library_search_update_own on public.library_search
  for update to authenticated
  using (
    created_by = (select auth.uid())
    and private.has_role(org_id, array['architect', 'operator', 'admin'])
  )
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));$arq$]);

-- ════ 20261222120000_library_fixes.sql ════
-- Arreglos del análisis del 2026-12-22 (docs/pendientes/migraciones-2026-12-22.md).
-- Va después de 20261222110000_library.sql.

set local lock_timeout = '5s';

-- ── 1. Borrar la cuenta de quien creó un producto confirmado ─
-- Al borrar una cuenta, catalog_item.created_by queda vacío. El disparador de W09 rechazaba ese cambio en
-- un producto confirmado y la cuenta no se podía borrar. Ahora deja pasar solo eso: que el autor se
-- vacíe y nada más. Todo lo demás de un producto confirmado sigue sin poder cambiarse.
create or replace function private.guard_confirmed_catalog()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'confirmed'
     and not (
       new.created_by is null
       and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by'
     ) then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;

-- ── 2. Las reglas nuevas también valen para lo que ya estaba ─
-- La librería las creó `not valid` para no revisar filas antiguas. No hay ninguna, así que se cierran.
alter table public.catalog_item validate constraint catalog_item_dims_mm;
alter table public.source_allowlist validate constraint source_allowlist_domain;

-- ── 3. Licencias de una lista cerrada ────────────────────────
-- Aprobar una escena exige que sus archivos tengan licencia. El arquitecto ahora registra archivos, y sin
-- esta lista bastaba con escribir cualquier cosa. Es la misma que ya rige para los agentes. Otra
-- licencia la registran operator y admin.
drop policy asset_insert_architect on public.asset;
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
    and license in ('CC0', 'CC-BY-4.0', 'manufacturer')
  );

-- ── 4. Un agente no firma por una persona ────────────────────
-- created_by toma auth.uid(), y un login de agente puede fijar ese dato en su sesión. Lo que crea un
-- agente queda sin autor.
drop policy agent_catalog_item_insert on public.catalog_item;
create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
    and confirmed_by is null
    and created_by is null
  );

-- ── 5. Aviso crítico del panel ───────────────────────────────
-- Ningún rol de la app tiene permiso sobre esta tabla. Con RLS y sin políticas queda cerrada dos veces.
-- private.agent_org_id() la sigue leyendo: corre como postgres, que es el dueño.
alter table private.agent_org_binding enable row level security;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222120000', 'library_fixes', array[$arq$-- Arreglos del análisis del 2026-12-22 (docs/pendientes/migraciones-2026-12-22.md).
-- Va después de 20261222110000_library.sql.

set local lock_timeout = '5s';

-- ── 1. Borrar la cuenta de quien creó un producto confirmado ─
-- Al borrar una cuenta, catalog_item.created_by queda vacío. El disparador de W09 rechazaba ese cambio en
-- un producto confirmado y la cuenta no se podía borrar. Ahora deja pasar solo eso: que el autor se
-- vacíe y nada más. Todo lo demás de un producto confirmado sigue sin poder cambiarse.
create or replace function private.guard_confirmed_catalog()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'confirmed'
     and not (
       new.created_by is null
       and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by'
     ) then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;

-- ── 2. Las reglas nuevas también valen para lo que ya estaba ─
-- La librería las creó `not valid` para no revisar filas antiguas. No hay ninguna, así que se cierran.
alter table public.catalog_item validate constraint catalog_item_dims_mm;
alter table public.source_allowlist validate constraint source_allowlist_domain;

-- ── 3. Licencias de una lista cerrada ────────────────────────
-- Aprobar una escena exige que sus archivos tengan licencia. El arquitecto ahora registra archivos, y sin
-- esta lista bastaba con escribir cualquier cosa. Es la misma que ya rige para los agentes. Otra
-- licencia la registran operator y admin.
drop policy asset_insert_architect on public.asset;
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
    and license in ('CC0', 'CC-BY-4.0', 'manufacturer')
  );

-- ── 4. Un agente no firma por una persona ────────────────────
-- created_by toma auth.uid(), y un login de agente puede fijar ese dato en su sesión. Lo que crea un
-- agente queda sin autor.
drop policy agent_catalog_item_insert on public.catalog_item;
create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
    and confirmed_by is null
    and created_by is null
  );

-- ── 5. Aviso crítico del panel ───────────────────────────────
-- Ningún rol de la app tiene permiso sobre esta tabla. Con RLS y sin políticas queda cerrada dos veces.
-- private.agent_org_id() la sigue leyendo: corre como postgres, que es el dueño.
alter table private.agent_org_binding enable row level security;$arq$]);

-- ════ 20261222130000_correction.sql ════
-- Correcciones: qué pidió la persona, qué entendió la IA y cómo terminó. De ahí aprende a entenderlo.
-- Reemplaza a docs/pendientes/correction-table.sql. Una fila por pedido, con la misma forma que
-- `Correction` de packages/plan-contract/src/corrections.ts: la app valida el detalle de cada jsonb con
-- ese contrato; la base cuida quién, de qué organización, qué se puede cambiar y cuánto dura.
--
-- Solo ArquiAgent. Levanta guarda lo suyo en su propio esquema: si algún día anota correcciones, van en
-- una tabla de `levanta` atada a sus piezas, no aquí.

set local lock_timeout = '5s';

create table public.correction (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  project_id uuid not null references public.project on delete cascade,
  -- Son frases de una persona: si se borra su cuenta, se van con ella. Quien ya hizo planos no se puede
  -- borrar (W09): a esa persona se le quita la membresía, y sus frases vencen al año.
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  app text not null default 'arquiagent' check (app = 'arquiagent'),
  at timestamptz not null default now(),
  surface text not null
    check (surface in ('sketch', 'plan', 'section', 'scene', 'texture', 'render')),
  asked jsonb not null check (jsonb_typeof(asked) = 'object'),
  context jsonb not null check (jsonb_typeof(context) = 'object'),
  agent jsonb not null check (jsonb_typeof(agent) = 'object'),
  cost jsonb check (jsonb_typeof(cost) = 'object'),
  outcome text not null default 'pending'
    check (outcome in ('pending', 'accepted', 'corrected', 'undone', 'answered', 'abandoned')),
  wrong text
    check (wrong in ('piece', 'direction', 'distance', 'unit', 'reading', 'symbol', 'vocabulary',
                     'geometry', 'asked_too_much', 'should_have_asked')),
  final jsonb check (jsonb_typeof(final) = 'object'),
  -- Frases y órdenes, no archivos. El tope de la app es menor (MAX_RECORD_BYTES, 100 kB).
  constraint correction_size check (
    octet_length(asked::text) + octet_length(context::text) + octet_length(agent::text)
      + coalesce(octet_length(final::text), 0) <= 262144
  )
);

comment on table public.correction is
  'Lo que se pidió, lo que se entendió y cómo terminó. Trae frases de proyectos: mismo cuidado que intent.';

-- Buscar parecidas y borrar lo vencido: siempre por organización.
create index correction_org_idx on public.correction (org_id, surface, at desc);
-- Claves foráneas: sin índice, borrar un plano o una cuenta recorre toda la tabla.
create index correction_project_idx on public.correction (project_id);
create index correction_user_idx on public.correction (user_id);

-- El plano tiene que ser de la misma organización que la fila (función de W09).
create trigger correction_same_org_refs
  before insert or update on public.correction
  for each row execute function private.enforce_same_org_refs();

-- Un año, igual que RETENTION_DAYS en la app: alcanza para que un proyecto enseñe al siguiente y no se
-- guardan frases para siempre. Se borra al anotar una nueva, sin trabajos programados; mientras tanto,
-- la política de lectura ya no la muestra.
create function private.expire_corrections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.correction c
  where c.org_id = new.org_id and c.at < now() - interval '365 days';
  return null;
end
$$;

revoke all on function private.expire_corrections() from public, anon, authenticated, service_role;

create trigger correction_expire
  after insert on public.correction
  for each row execute function private.expire_corrections();

-- ── Permisos ─────────────────────────────────────────────────
alter table public.correction enable row level security;
revoke all on public.correction from anon, authenticated, agent_role;
grant select, insert, update, delete on public.correction to service_role;

-- Sin `cost`: los costos no los ve cualquiera (igual que proposal.cost_usd). La app pide las columnas.
grant select (id, org_id, project_id, user_id, app, at, surface, asked, context, agent, outcome, wrong, final)
  on public.correction to authenticated;
grant delete on public.correction to authenticated;
-- Nace pendiente, y el autor y la hora los pone la base.
grant insert (id, org_id, project_id, surface, asked, context, agent, cost)
  on public.correction to authenticated;
-- Lo pedido y lo entendido no se reescriben: solo se anota cómo terminó. Lo puede anotar cualquier
-- arquitecto o admin de la organización, porque uno puede deshacer en el plano lo que pidió el otro.
grant update (outcome, wrong, final) on public.correction to authenticated;

create policy correction_select on public.correction
  for select to authenticated
  using (private.is_member(org_id) and at >= now() - interval '365 days');

create policy correction_insert_architect on public.correction
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy correction_update_architect on public.correction
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (private.has_role(org_id, array['architect', 'admin']) and outcome <> 'pending');

-- Olvidar lo aprendido, igual que learned_note.
create policy correction_delete_architect on public.correction
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222130000', 'correction', array[$arq$-- Correcciones: qué pidió la persona, qué entendió la IA y cómo terminó. De ahí aprende a entenderlo.
-- Reemplaza a docs/pendientes/correction-table.sql. Una fila por pedido, con la misma forma que
-- `Correction` de packages/plan-contract/src/corrections.ts: la app valida el detalle de cada jsonb con
-- ese contrato; la base cuida quién, de qué organización, qué se puede cambiar y cuánto dura.
--
-- Solo ArquiAgent. Levanta guarda lo suyo en su propio esquema: si algún día anota correcciones, van en
-- una tabla de `levanta` atada a sus piezas, no aquí.

set local lock_timeout = '5s';

create table public.correction (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  project_id uuid not null references public.project on delete cascade,
  -- Son frases de una persona: si se borra su cuenta, se van con ella. Quien ya hizo planos no se puede
  -- borrar (W09): a esa persona se le quita la membresía, y sus frases vencen al año.
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  app text not null default 'arquiagent' check (app = 'arquiagent'),
  at timestamptz not null default now(),
  surface text not null
    check (surface in ('sketch', 'plan', 'section', 'scene', 'texture', 'render')),
  asked jsonb not null check (jsonb_typeof(asked) = 'object'),
  context jsonb not null check (jsonb_typeof(context) = 'object'),
  agent jsonb not null check (jsonb_typeof(agent) = 'object'),
  cost jsonb check (jsonb_typeof(cost) = 'object'),
  outcome text not null default 'pending'
    check (outcome in ('pending', 'accepted', 'corrected', 'undone', 'answered', 'abandoned')),
  wrong text
    check (wrong in ('piece', 'direction', 'distance', 'unit', 'reading', 'symbol', 'vocabulary',
                     'geometry', 'asked_too_much', 'should_have_asked')),
  final jsonb check (jsonb_typeof(final) = 'object'),
  -- Frases y órdenes, no archivos. El tope de la app es menor (MAX_RECORD_BYTES, 100 kB).
  constraint correction_size check (
    octet_length(asked::text) + octet_length(context::text) + octet_length(agent::text)
      + coalesce(octet_length(final::text), 0) <= 262144
  )
);

comment on table public.correction is
  'Lo que se pidió, lo que se entendió y cómo terminó. Trae frases de proyectos: mismo cuidado que intent.';

-- Buscar parecidas y borrar lo vencido: siempre por organización.
create index correction_org_idx on public.correction (org_id, surface, at desc);
-- Claves foráneas: sin índice, borrar un plano o una cuenta recorre toda la tabla.
create index correction_project_idx on public.correction (project_id);
create index correction_user_idx on public.correction (user_id);

-- El plano tiene que ser de la misma organización que la fila (función de W09).
create trigger correction_same_org_refs
  before insert or update on public.correction
  for each row execute function private.enforce_same_org_refs();

-- Un año, igual que RETENTION_DAYS en la app: alcanza para que un proyecto enseñe al siguiente y no se
-- guardan frases para siempre. Se borra al anotar una nueva, sin trabajos programados; mientras tanto,
-- la política de lectura ya no la muestra.
create function private.expire_corrections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.correction c
  where c.org_id = new.org_id and c.at < now() - interval '365 days';
  return null;
end
$$;

revoke all on function private.expire_corrections() from public, anon, authenticated, service_role;

create trigger correction_expire
  after insert on public.correction
  for each row execute function private.expire_corrections();

-- ── Permisos ─────────────────────────────────────────────────
alter table public.correction enable row level security;
revoke all on public.correction from anon, authenticated, agent_role;
grant select, insert, update, delete on public.correction to service_role;

-- Sin `cost`: los costos no los ve cualquiera (igual que proposal.cost_usd). La app pide las columnas.
grant select (id, org_id, project_id, user_id, app, at, surface, asked, context, agent, outcome, wrong, final)
  on public.correction to authenticated;
grant delete on public.correction to authenticated;
-- Nace pendiente, y el autor y la hora los pone la base.
grant insert (id, org_id, project_id, surface, asked, context, agent, cost)
  on public.correction to authenticated;
-- Lo pedido y lo entendido no se reescriben: solo se anota cómo terminó. Lo puede anotar cualquier
-- arquitecto o admin de la organización, porque uno puede deshacer en el plano lo que pidió el otro.
grant update (outcome, wrong, final) on public.correction to authenticated;

create policy correction_select on public.correction
  for select to authenticated
  using (private.is_member(org_id) and at >= now() - interval '365 days');

create policy correction_insert_architect on public.correction
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy correction_update_architect on public.correction
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (private.has_role(org_id, array['architect', 'admin']) and outcome <> 'pending');

-- Olvidar lo aprendido, igual que learned_note.
create policy correction_delete_architect on public.correction
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));$arq$]);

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
