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
