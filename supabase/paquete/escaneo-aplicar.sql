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
        is distinct from array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000', '20261222160000', '20261222170000', '20261223120000'] then
    raise exception 'La base no está como se esperaba: falta aplicar una migración anterior, los escaneos ya están aplicados, o la base tiene una que este archivo no conoce y hay que generarlo de nuevo. No se cambió nada.';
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

-- ════ 20261223160000_levanta_scan.sql ════
-- Levanta v2 · Escaneos: de las fotos a la geometría, su escala, lo que armó la IA y los equipos vistos.
-- Encargo: docs/levanta-v2/partes/G-base-de-datos.md. Agrega cuatro tablas al esquema `levanta`.
-- De lo que ya existía cambia solo esto: `purge_deleted_survey` borra también los escaneos, una persona
-- no crea a mano un trabajo `scan.reconstruct`, y el bucket `levanta` acepta GLB.
--
-- Códigos de error:
--   42501  no tienes permiso
--   23503  no existe, fue borrado o es de otra organización: responde igual en los tres casos
--   23505  ese número ya está
--   23514  un dato no cumple una regla, o el número se salta uno
--   55000  el escaneo no está en el estado que hace falta, o el turno del worker ya no vale
--   22023  faltan argumentos o se contradicen
--
-- Orden de los bloqueos, igual en todas las funciones: pieza, trabajo, escaneo.

-- Bloqueo breve sobre public.job, public.catalog_item, auth.users y storage.objects (la política nueva
-- frena un instante las subidas de todos los buckets). Si la app está ocupada, falla y se repite.
set local lock_timeout = '5s';

-- Para que un equipo apunte solo a productos de su organización.
alter table public.catalog_item add constraint catalog_item_id_org_key unique (id, org_id);

-- ── Escaneo ──────────────────────────────────────────────────
-- El id lo crea el teléfono, como en survey. La geometría tiene forma, no tamaño: no está en mm.
create table levanta.scan (
  id uuid primary key,
  org_id uuid not null,
  survey_id uuid not null,
  status text not null default 'uploading'
    check (status in ('uploading', 'queued', 'running', 'ready', 'failed')),
  photo_count int not null check (photo_count between 1 and 400),
  geometry jsonb,              -- ScanGeometry, de packages/scan-contract
  engine text check (length(engine) between 1 and 120),
  error_code text check (error_code ~ '^[A-Za-z][A-Za-z0-9_]{0,59}$'),  -- un código, nunca una frase
  job_id uuid references public.job on delete set null,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, org_id),
  foreign key (survey_id, org_id) references levanta.survey (id, org_id) on delete cascade,
  check (jsonb_typeof(geometry) = 'object' and octet_length(geometry::text) <= 2097152),
  check ((status = 'ready') = (geometry is not null)),
  check ((status = 'failed') = (error_code is not null)),
  check (geometry is null or engine is not null)
);

create index scan_survey_idx on levanta.scan (survey_id, created_at);
create index scan_job_idx on levanta.scan (job_id);
create index scan_created_by_idx on levanta.scan (created_by);

-- ── Versión de la escala ─────────────────────────────────────
-- No se cambia: una medida mejor es una versión nueva, y volver a una anterior también.
create table levanta.scale_version (
  id uuid primary key,
  org_id uuid not null,
  scan_id uuid not null,
  seq int not null check (seq > 0),
  scale_references jsonb not null,   -- las ScaleReference que se usaron
  mm_per_unit double precision not null check (mm_per_unit > 0 and mm_per_unit < 'Infinity'),
  relative_error double precision not null
    check (relative_error >= 0 and relative_error < 'Infinity'),
  provisional boolean not null,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (scan_id, seq),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  check (jsonb_typeof(scale_references) = 'array' and octet_length(scale_references::text) <= 65536),
  -- Lista cerrada: solo una referencia en uso y medida de verdad da la escala (`givesScale` en
  -- scan-contract). Un tipo nuevo se agrega aquí con su migración.
  constraint scale_version_real_reference check (
    provisional
    or jsonb_path_exists(
      scale_references,
      '$[*] ? (@.status == "active" && (@.kind == "laser" || @.kind == "tape" || @.kind == "lidar"
        || @.kind == "known" || @.kind == "spec_sheet" || @.kind == "marker_sheet"))'
    )
  )
);

create index scale_version_created_by_idx on levanta.scale_version (created_by);

-- ── Lo que armó la IA ────────────────────────────────────────
-- Una fila por geometría y clave de caché: antes de llamar a la IA se busca aquí.
create table levanta.scan_model (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  scan_id uuid not null,
  cache_key text not null check (length(cache_key) between 1 and 200),
  model text not null check (length(model) between 1 and 80),
  cost_usd numeric(10,5) not null check (cost_usd >= 0 and cost_usd < 'Infinity'),  -- la app no lo lee
  built jsonb not null,
  created_at timestamptz not null default now(),
  unique (scan_id, cache_key),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  check (jsonb_typeof(built) = 'object' and octet_length(built::text) <= 1048576)
);

-- ── Equipo o instalación ─────────────────────────────────────
-- confirmed_at dice si alguien confirmó; confirmed_by queda vacío si esa cuenta se borra.
create table levanta.item (
  id uuid primary key,
  org_id uuid not null,
  scan_id uuid not null,
  box_id text check (length(box_id) between 1 and 64),  -- bulto de la geometría, si salió de uno
  kind text not null check (kind in ('equipment', 'installation')),
  name text not null check (length(btrim(name)) between 1 and 80),
  brand text check (length(btrim(brand)) between 1 and 80),
  model text check (length(btrim(model)) between 1 and 80),
  -- De la placa. Apagados: ninguna función los escribe y la app no puede, hasta que Amaru decida.
  serial_number text check (length(btrim(serial_number)) between 1 and 80),
  made_year int check (made_year between 1950 and 2100),
  year_source text check (
    year_source = 'plate' or (year_source ~ '^https://[^[:space:]]+$' and length(year_source) <= 500)
  ),
  confirmed_by uuid references auth.users on delete set null,
  confirmed_at timestamptz,
  catalog_item_id uuid,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  constraint item_catalog_item_fkey foreign key (catalog_item_id, org_id)
    references public.catalog_item (id, org_id) on delete set null (catalog_item_id),
  constraint item_product_needs_person check (catalog_item_id is null or confirmed_at is not null),
  constraint item_year_needs_source check ((made_year is null) = (year_source is null))
);

create index item_scan_idx on levanta.item (scan_id);
create index item_catalog_item_idx on levanta.item (catalog_item_id);
create index item_confirmed_by_idx on levanta.item (confirmed_by);
create index item_created_by_idx on levanta.item (created_by);

-- ── Guardas al insertar ──────────────────────────────────────
-- Corren antes que las políticas: por eso revisan primero el permiso, igual que guard_new_version.
create function levanta.guard_new_scan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
  return new;
end
$$;

create trigger scan_guard_new
  before insert on levanta.scan
  for each row execute function levanta.guard_new_scan();

create function levanta.guard_new_scale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_last int;
begin
  if auth.uid() is not null
     and not private.has_role(new.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para subir a esta organización' using errcode = '42501';
  end if;
  select s.status into v_status from levanta.scan s
  where s.id = new.scan_id and s.org_id = new.org_id
  for share;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', new.scan_id using errcode = '23503';
  end if;
  if v_status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', new.scan_id using errcode = '55000';
  end if;
  select coalesce(max(v.seq), 0) into v_last
  from levanta.scale_version v where v.scan_id = new.scan_id;
  if new.seq > v_last + 1 then
    raise exception 'la versión % se salta un número: la última es %', new.seq, v_last
      using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger scale_version_guard_new
  before insert on levanta.scale_version
  for each row execute function levanta.guard_new_scale();

-- ── Pedir la reconstrucción ──────────────────────────────────
-- El arquitecto no puede escribir en `job`: esta función crea ese único tipo de trabajo, para un escaneo
-- que ya existe, y lo devuelve. Repetirla devuelve el mismo; después de fallar, crea otro.
create function levanta.request_scan(p_scan uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
  v_job uuid;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan;
  if not found or not private.is_member(v_scan.org_id) then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if not private.has_role(v_scan.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para pedir una reconstrucción' using errcode = '42501';
  end if;

  -- La pieza primero: si alguien la está borrando, uno de los dos espera y no queda un trabajo suelto.
  perform 1 from levanta.survey s where s.id = v_scan.survey_id for share;
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status = 'ready'
     or (v_scan.status in ('queued', 'running') and v_scan.job_id is not null) then
    return v_scan.job_id;
  end if;

  insert into public.job (org_id, type, payload)
  values (
    v_scan.org_id,
    'scan.reconstruct',
    jsonb_build_object(
      'org_id', v_scan.org_id, 'survey_id', v_scan.survey_id, 'scan_id', v_scan.id
    )
  )
  returning id into v_job;
  update levanta.scan
  set status = 'queued', job_id = v_job, engine = null, error_code = null, finished_at = null
  where id = p_scan;
  return v_job;
end
$$;

-- La política de W09 deja a operator y admin crear trabajos de cualquier tipo, con el contenido que
-- quieran. De este tipo, solo los que crea request_scan.
create policy job_scan_only_by_request on public.job
  as restrictive
  for insert to authenticated
  with check (type <> 'scan.reconstruct');

-- ── Worker ───────────────────────────────────────────────────
-- El turno de un worker es el trabajo y el número de intento que recibió al tomarlo de la cola: el mismo
-- par con que la cola decide quién puede cerrarlo. Si el plazo venció y otro lo tomó, o si se canceló y se
-- pidió de nuevo, el atrasado recibe 55000 y no toca nada.
create function levanta.has_turn(p_scan levanta.scan, p_job uuid, p_attempt int)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.job j
    where j.id = p_job
      and j.id = p_scan.job_id
      and j.status = 'running'
      and j.attempts = p_attempt
  )
$$;

-- Si responde status = 'ready', un intento anterior ya lo guardó y solo falta cerrar el trabajo.
create function levanta.start_scan(p_scan uuid, p_job uuid, p_attempt int)
returns table (org_id uuid, survey_id uuid, photo_count int, status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status = 'failed' or not levanta.has_turn(v_scan, p_job, p_attempt) then
    raise exception 'el turno para el escaneo % ya no vale', p_scan using errcode = '55000';
  end if;
  if v_scan.status <> 'ready' then
    update levanta.scan s set status = 'running' where s.id = p_scan;
    v_scan.status := 'running';
  end if;
  return query select v_scan.org_id, v_scan.survey_id, v_scan.photo_count, v_scan.status;
end
$$;

-- Con geometría queda 'ready'; con un código, 'failed', y es definitivo: un error pasajero se le deja a la
-- cola, que reintenta. Lo ya listo no se pisa: repetir en el mismo turno no hace nada.
create function levanta.finish_scan(
  p_scan uuid, p_job uuid, p_attempt int, p_geometry jsonb, p_engine text, p_error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  if (p_geometry is null) = (p_error_code is null) then
    raise exception 'se termina con una geometría o con un código de error, uno de los dos'
      using errcode = '22023';
  end if;
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status not in ('running', 'ready')
     or not levanta.has_turn(v_scan, p_job, p_attempt) then
    raise exception 'el turno para el escaneo % ya no vale', p_scan using errcode = '55000';
  end if;
  if v_scan.status = 'ready' then
    return;
  end if;
  update levanta.scan
  set status = case when p_geometry is null then 'failed' else 'ready' end,
      geometry = p_geometry,
      engine = p_engine,
      error_code = p_error_code,
      finished_at = now()
  where id = p_scan;
end
$$;

-- La cola cierra sola un trabajo vencido y el operador puede cancelarlo. Sin esto, el escaneo quedaría
-- esperando para siempre y no se podría pedir de nuevo.
create function levanta.close_scan_of_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update levanta.scan
  set status = 'failed',
      error_code = case new.status
        when 'failed' then 'JOB_FAILED'
        when 'cancelled' then 'JOB_CANCELLED'
        else 'JOB_WITHOUT_RESULT'
      end,
      finished_at = now()
  where job_id = new.id and status in ('queued', 'running');
  return null;
end
$$;

create trigger job_close_scan
  after update of status on public.job
  for each row
  when (new.type = 'scan.reconstruct' and new.status in ('done', 'failed', 'cancelled'))
  execute function levanta.close_scan_of_job();

-- Lo que se necesita para armar el modelo: la geometría, y lo ya armado con esa clave si lo hay. Con
-- `built` no se llama a la IA: solo se paga cuando viene nulo.
create function levanta.load_scan_model(p_scan uuid, p_cache_key text)
returns table (geometry jsonb, built jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', p_scan using errcode = '55000';
  end if;
  return query select v_scan.geometry, (
    select m.built from levanta.scan_model m
    where m.scan_id = p_scan and m.cache_key = p_cache_key
  );
end
$$;

-- Guarda lo que respondió la IA. La misma clave dos veces deja lo primero y devuelve su id.
create function levanta.save_scan_model(
  p_scan uuid, p_cache_key text, p_model text, p_cost_usd numeric, p_built jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
  v_id uuid;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan for share;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', p_scan using errcode = '55000';
  end if;
  insert into levanta.scan_model (org_id, scan_id, cache_key, model, cost_usd, built)
  values (v_scan.org_id, p_scan, p_cache_key, p_model, p_cost_usd, p_built)
  on conflict (scan_id, cache_key) do nothing
  returning id into v_id;
  if v_id is null then
    select m.id into v_id from levanta.scan_model m
    where m.scan_id = p_scan and m.cache_key = p_cache_key;
  end if;
  return v_id;
end
$$;

-- ── Confirmar un equipo ──────────────────────────────────────
-- La persona dice qué es, y si corresponde a un producto de la librería, en un solo paso. Es la única
-- forma de cambiar un item. Repetirla corrige: vale lo último que se dijo.
create function levanta.confirm_item(
  p_item uuid, p_name text, p_brand text default null, p_model text default null,
  p_catalog_item uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select i.org_id into v_org from levanta.item i where i.id = p_item;
  if not found or not private.is_member(v_org) then
    raise exception 'el equipo % no existe o fue borrado', p_item using errcode = '23503';
  end if;
  if not private.has_role(v_org, array['architect', 'admin']) then
    raise exception 'sin permiso para confirmar equipos' using errcode = '42501';
  end if;
  update levanta.item
  set name = p_name, brand = p_brand, model = p_model, catalog_item_id = p_catalog_item,
      confirmed_by = auth.uid(), confirmed_at = now()
  where id = p_item;
end
$$;

-- ── Borrar la pieza ──────────────────────────────────────────
-- Igual que en 20261222100000_levanta_schema.sql, y además anula sus trabajos y borra sus escaneos. Lo
-- que cuelga de un escaneo se va con él.
create or replace function levanta.purge_deleted_survey()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.job j set status = 'cancelled', finished_at = now()
  where j.status in ('queued', 'running')
    and j.id in (select s.job_id from levanta.scan s where s.survey_id = new.id);
  delete from levanta.scan s where s.survey_id = new.id;
  delete from levanta.survey_version v where v.survey_id = new.id;
  new.deleted_at := now();
  new.name := null;
  new.project_name := null;
  new.surveyed_on := null;
  return new;
end
$$;

-- ── Permisos ─────────────────────────────────────────────────
-- service_role es el rol de los workers (services/cad-worker). Entra al esquema solo por sus cuatro
-- funciones: no tiene permiso sobre ninguna tabla.
grant usage on schema levanta to service_role;

revoke all on function
  levanta.guard_new_scan(),
  levanta.guard_new_scale(),
  levanta.close_scan_of_job(),
  levanta.has_turn(levanta.scan, uuid, int),
  levanta.request_scan(uuid),
  levanta.confirm_item(uuid, text, text, text, uuid),
  levanta.start_scan(uuid, uuid, int),
  levanta.finish_scan(uuid, uuid, int, jsonb, text, text),
  levanta.load_scan_model(uuid, text),
  levanta.save_scan_model(uuid, text, text, numeric, jsonb)
from public, anon, authenticated, service_role;

grant execute on function
  levanta.request_scan(uuid),
  levanta.confirm_item(uuid, text, text, text, uuid)
to authenticated;

grant execute on function
  levanta.start_scan(uuid, uuid, int),
  levanta.finish_scan(uuid, uuid, int, jsonb, text, text),
  levanta.load_scan_model(uuid, text),
  levanta.save_scan_model(uuid, text, text, numeric, jsonb)
to service_role;

alter table levanta.scan enable row level security;
alter table levanta.scale_version enable row level security;
alter table levanta.scan_model enable row level security;
alter table levanta.item enable row level security;

grant select on levanta.scan, levanta.scale_version, levanta.item to authenticated;
grant select (id, org_id, scan_id, cache_key, model, built, created_at)
  on levanta.scan_model to authenticated;
grant insert (id, org_id, survey_id, photo_count) on levanta.scan to authenticated;
grant insert (id, org_id, scan_id, seq, scale_references, mm_per_unit, relative_error, provisional)
  on levanta.scale_version to authenticated;
grant insert (id, org_id, scan_id, box_id, kind, name, brand, model) on levanta.item to authenticated;
grant delete on levanta.item to authenticated;

create policy scan_select on levanta.scan
  for select to authenticated
  using (private.is_member(org_id));

create policy scan_insert on levanta.scan
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy scale_version_select on levanta.scale_version
  for select to authenticated
  using (private.is_member(org_id));

create policy scale_version_insert on levanta.scale_version
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy scan_model_select on levanta.scan_model
  for select to authenticated
  using (private.is_member(org_id));

create policy item_select on levanta.item
  for select to authenticated
  using (private.is_member(org_id));

create policy item_insert on levanta.item
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy item_delete on levanta.item
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

-- ── Archivos ─────────────────────────────────────────────────
-- El bucket acepta GLB, pero el modelo lo sube el servidor: una persona sigue subiendo solo lo de antes.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'model/gltf-binary')
where id = 'levanta';

create policy levanta_files_no_model on storage.objects
  as restrictive
  for insert to authenticated
  with check (
    bucket_id <> 'levanta'
    or (
      name !~* '\.glb$'
      and coalesce(metadata ->> 'mimetype', '') !~* '^\s*model/gltf'
    )
  );

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261223160000', 'levanta_scan', array[$arq$-- Levanta v2 · Escaneos: de las fotos a la geometría, su escala, lo que armó la IA y los equipos vistos.
-- Encargo: docs/levanta-v2/partes/G-base-de-datos.md. Agrega cuatro tablas al esquema `levanta`.
-- De lo que ya existía cambia solo esto: `purge_deleted_survey` borra también los escaneos, una persona
-- no crea a mano un trabajo `scan.reconstruct`, y el bucket `levanta` acepta GLB.
--
-- Códigos de error:
--   42501  no tienes permiso
--   23503  no existe, fue borrado o es de otra organización: responde igual en los tres casos
--   23505  ese número ya está
--   23514  un dato no cumple una regla, o el número se salta uno
--   55000  el escaneo no está en el estado que hace falta, o el turno del worker ya no vale
--   22023  faltan argumentos o se contradicen
--
-- Orden de los bloqueos, igual en todas las funciones: pieza, trabajo, escaneo.

-- Bloqueo breve sobre public.job, public.catalog_item, auth.users y storage.objects (la política nueva
-- frena un instante las subidas de todos los buckets). Si la app está ocupada, falla y se repite.
set local lock_timeout = '5s';

-- Para que un equipo apunte solo a productos de su organización.
alter table public.catalog_item add constraint catalog_item_id_org_key unique (id, org_id);

-- ── Escaneo ──────────────────────────────────────────────────
-- El id lo crea el teléfono, como en survey. La geometría tiene forma, no tamaño: no está en mm.
create table levanta.scan (
  id uuid primary key,
  org_id uuid not null,
  survey_id uuid not null,
  status text not null default 'uploading'
    check (status in ('uploading', 'queued', 'running', 'ready', 'failed')),
  photo_count int not null check (photo_count between 1 and 400),
  geometry jsonb,              -- ScanGeometry, de packages/scan-contract
  engine text check (length(engine) between 1 and 120),
  error_code text check (error_code ~ '^[A-Za-z][A-Za-z0-9_]{0,59}$'),  -- un código, nunca una frase
  job_id uuid references public.job on delete set null,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, org_id),
  foreign key (survey_id, org_id) references levanta.survey (id, org_id) on delete cascade,
  check (jsonb_typeof(geometry) = 'object' and octet_length(geometry::text) <= 2097152),
  check ((status = 'ready') = (geometry is not null)),
  check ((status = 'failed') = (error_code is not null)),
  check (geometry is null or engine is not null)
);

create index scan_survey_idx on levanta.scan (survey_id, created_at);
create index scan_job_idx on levanta.scan (job_id);
create index scan_created_by_idx on levanta.scan (created_by);

-- ── Versión de la escala ─────────────────────────────────────
-- No se cambia: una medida mejor es una versión nueva, y volver a una anterior también.
create table levanta.scale_version (
  id uuid primary key,
  org_id uuid not null,
  scan_id uuid not null,
  seq int not null check (seq > 0),
  scale_references jsonb not null,   -- las ScaleReference que se usaron
  mm_per_unit double precision not null check (mm_per_unit > 0 and mm_per_unit < 'Infinity'),
  relative_error double precision not null
    check (relative_error >= 0 and relative_error < 'Infinity'),
  provisional boolean not null,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (scan_id, seq),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  check (jsonb_typeof(scale_references) = 'array' and octet_length(scale_references::text) <= 65536),
  -- Lista cerrada: solo una referencia en uso y medida de verdad da la escala (`givesScale` en
  -- scan-contract). Un tipo nuevo se agrega aquí con su migración.
  constraint scale_version_real_reference check (
    provisional
    or jsonb_path_exists(
      scale_references,
      '$[*] ? (@.status == "active" && (@.kind == "laser" || @.kind == "tape" || @.kind == "lidar"
        || @.kind == "known" || @.kind == "spec_sheet" || @.kind == "marker_sheet"))'
    )
  )
);

create index scale_version_created_by_idx on levanta.scale_version (created_by);

-- ── Lo que armó la IA ────────────────────────────────────────
-- Una fila por geometría y clave de caché: antes de llamar a la IA se busca aquí.
create table levanta.scan_model (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  scan_id uuid not null,
  cache_key text not null check (length(cache_key) between 1 and 200),
  model text not null check (length(model) between 1 and 80),
  cost_usd numeric(10,5) not null check (cost_usd >= 0 and cost_usd < 'Infinity'),  -- la app no lo lee
  built jsonb not null,
  created_at timestamptz not null default now(),
  unique (scan_id, cache_key),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  check (jsonb_typeof(built) = 'object' and octet_length(built::text) <= 1048576)
);

-- ── Equipo o instalación ─────────────────────────────────────
-- confirmed_at dice si alguien confirmó; confirmed_by queda vacío si esa cuenta se borra.
create table levanta.item (
  id uuid primary key,
  org_id uuid not null,
  scan_id uuid not null,
  box_id text check (length(box_id) between 1 and 64),  -- bulto de la geometría, si salió de uno
  kind text not null check (kind in ('equipment', 'installation')),
  name text not null check (length(btrim(name)) between 1 and 80),
  brand text check (length(btrim(brand)) between 1 and 80),
  model text check (length(btrim(model)) between 1 and 80),
  -- De la placa. Apagados: ninguna función los escribe y la app no puede, hasta que Amaru decida.
  serial_number text check (length(btrim(serial_number)) between 1 and 80),
  made_year int check (made_year between 1950 and 2100),
  year_source text check (
    year_source = 'plate' or (year_source ~ '^https://[^[:space:]]+$' and length(year_source) <= 500)
  ),
  confirmed_by uuid references auth.users on delete set null,
  confirmed_at timestamptz,
  catalog_item_id uuid,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  foreign key (scan_id, org_id) references levanta.scan (id, org_id) on delete cascade,
  constraint item_catalog_item_fkey foreign key (catalog_item_id, org_id)
    references public.catalog_item (id, org_id) on delete set null (catalog_item_id),
  constraint item_product_needs_person check (catalog_item_id is null or confirmed_at is not null),
  constraint item_year_needs_source check ((made_year is null) = (year_source is null))
);

create index item_scan_idx on levanta.item (scan_id);
create index item_catalog_item_idx on levanta.item (catalog_item_id);
create index item_confirmed_by_idx on levanta.item (confirmed_by);
create index item_created_by_idx on levanta.item (created_by);

-- ── Guardas al insertar ──────────────────────────────────────
-- Corren antes que las políticas: por eso revisan primero el permiso, igual que guard_new_version.
create function levanta.guard_new_scan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
  return new;
end
$$;

create trigger scan_guard_new
  before insert on levanta.scan
  for each row execute function levanta.guard_new_scan();

create function levanta.guard_new_scale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_last int;
begin
  if auth.uid() is not null
     and not private.has_role(new.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para subir a esta organización' using errcode = '42501';
  end if;
  select s.status into v_status from levanta.scan s
  where s.id = new.scan_id and s.org_id = new.org_id
  for share;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', new.scan_id using errcode = '23503';
  end if;
  if v_status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', new.scan_id using errcode = '55000';
  end if;
  select coalesce(max(v.seq), 0) into v_last
  from levanta.scale_version v where v.scan_id = new.scan_id;
  if new.seq > v_last + 1 then
    raise exception 'la versión % se salta un número: la última es %', new.seq, v_last
      using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger scale_version_guard_new
  before insert on levanta.scale_version
  for each row execute function levanta.guard_new_scale();

-- ── Pedir la reconstrucción ──────────────────────────────────
-- El arquitecto no puede escribir en `job`: esta función crea ese único tipo de trabajo, para un escaneo
-- que ya existe, y lo devuelve. Repetirla devuelve el mismo; después de fallar, crea otro.
create function levanta.request_scan(p_scan uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
  v_job uuid;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan;
  if not found or not private.is_member(v_scan.org_id) then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if not private.has_role(v_scan.org_id, array['architect', 'admin']) then
    raise exception 'sin permiso para pedir una reconstrucción' using errcode = '42501';
  end if;

  -- La pieza primero: si alguien la está borrando, uno de los dos espera y no queda un trabajo suelto.
  perform 1 from levanta.survey s where s.id = v_scan.survey_id for share;
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status = 'ready'
     or (v_scan.status in ('queued', 'running') and v_scan.job_id is not null) then
    return v_scan.job_id;
  end if;

  insert into public.job (org_id, type, payload)
  values (
    v_scan.org_id,
    'scan.reconstruct',
    jsonb_build_object(
      'org_id', v_scan.org_id, 'survey_id', v_scan.survey_id, 'scan_id', v_scan.id
    )
  )
  returning id into v_job;
  update levanta.scan
  set status = 'queued', job_id = v_job, engine = null, error_code = null, finished_at = null
  where id = p_scan;
  return v_job;
end
$$;

-- La política de W09 deja a operator y admin crear trabajos de cualquier tipo, con el contenido que
-- quieran. De este tipo, solo los que crea request_scan.
create policy job_scan_only_by_request on public.job
  as restrictive
  for insert to authenticated
  with check (type <> 'scan.reconstruct');

-- ── Worker ───────────────────────────────────────────────────
-- El turno de un worker es el trabajo y el número de intento que recibió al tomarlo de la cola: el mismo
-- par con que la cola decide quién puede cerrarlo. Si el plazo venció y otro lo tomó, o si se canceló y se
-- pidió de nuevo, el atrasado recibe 55000 y no toca nada.
create function levanta.has_turn(p_scan levanta.scan, p_job uuid, p_attempt int)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.job j
    where j.id = p_job
      and j.id = p_scan.job_id
      and j.status = 'running'
      and j.attempts = p_attempt
  )
$$;

-- Si responde status = 'ready', un intento anterior ya lo guardó y solo falta cerrar el trabajo.
create function levanta.start_scan(p_scan uuid, p_job uuid, p_attempt int)
returns table (org_id uuid, survey_id uuid, photo_count int, status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status = 'failed' or not levanta.has_turn(v_scan, p_job, p_attempt) then
    raise exception 'el turno para el escaneo % ya no vale', p_scan using errcode = '55000';
  end if;
  if v_scan.status <> 'ready' then
    update levanta.scan s set status = 'running' where s.id = p_scan;
    v_scan.status := 'running';
  end if;
  return query select v_scan.org_id, v_scan.survey_id, v_scan.photo_count, v_scan.status;
end
$$;

-- Con geometría queda 'ready'; con un código, 'failed', y es definitivo: un error pasajero se le deja a la
-- cola, que reintenta. Lo ya listo no se pisa: repetir en el mismo turno no hace nada.
create function levanta.finish_scan(
  p_scan uuid, p_job uuid, p_attempt int, p_geometry jsonb, p_engine text, p_error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  if (p_geometry is null) = (p_error_code is null) then
    raise exception 'se termina con una geometría o con un código de error, uno de los dos'
      using errcode = '22023';
  end if;
  select * into v_scan from levanta.scan s where s.id = p_scan for update;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status not in ('running', 'ready')
     or not levanta.has_turn(v_scan, p_job, p_attempt) then
    raise exception 'el turno para el escaneo % ya no vale', p_scan using errcode = '55000';
  end if;
  if v_scan.status = 'ready' then
    return;
  end if;
  update levanta.scan
  set status = case when p_geometry is null then 'failed' else 'ready' end,
      geometry = p_geometry,
      engine = p_engine,
      error_code = p_error_code,
      finished_at = now()
  where id = p_scan;
end
$$;

-- La cola cierra sola un trabajo vencido y el operador puede cancelarlo. Sin esto, el escaneo quedaría
-- esperando para siempre y no se podría pedir de nuevo.
create function levanta.close_scan_of_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update levanta.scan
  set status = 'failed',
      error_code = case new.status
        when 'failed' then 'JOB_FAILED'
        when 'cancelled' then 'JOB_CANCELLED'
        else 'JOB_WITHOUT_RESULT'
      end,
      finished_at = now()
  where job_id = new.id and status in ('queued', 'running');
  return null;
end
$$;

create trigger job_close_scan
  after update of status on public.job
  for each row
  when (new.type = 'scan.reconstruct' and new.status in ('done', 'failed', 'cancelled'))
  execute function levanta.close_scan_of_job();

-- Lo que se necesita para armar el modelo: la geometría, y lo ya armado con esa clave si lo hay. Con
-- `built` no se llama a la IA: solo se paga cuando viene nulo.
create function levanta.load_scan_model(p_scan uuid, p_cache_key text)
returns table (geometry jsonb, built jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', p_scan using errcode = '55000';
  end if;
  return query select v_scan.geometry, (
    select m.built from levanta.scan_model m
    where m.scan_id = p_scan and m.cache_key = p_cache_key
  );
end
$$;

-- Guarda lo que respondió la IA. La misma clave dos veces deja lo primero y devuelve su id.
create function levanta.save_scan_model(
  p_scan uuid, p_cache_key text, p_model text, p_cost_usd numeric, p_built jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan levanta.scan;
  v_id uuid;
begin
  select * into v_scan from levanta.scan s where s.id = p_scan for share;
  if not found then
    raise exception 'el escaneo % no existe o fue borrado', p_scan using errcode = '23503';
  end if;
  if v_scan.status <> 'ready' then
    raise exception 'el escaneo % todavía no tiene geometría', p_scan using errcode = '55000';
  end if;
  insert into levanta.scan_model (org_id, scan_id, cache_key, model, cost_usd, built)
  values (v_scan.org_id, p_scan, p_cache_key, p_model, p_cost_usd, p_built)
  on conflict (scan_id, cache_key) do nothing
  returning id into v_id;
  if v_id is null then
    select m.id into v_id from levanta.scan_model m
    where m.scan_id = p_scan and m.cache_key = p_cache_key;
  end if;
  return v_id;
end
$$;

-- ── Confirmar un equipo ──────────────────────────────────────
-- La persona dice qué es, y si corresponde a un producto de la librería, en un solo paso. Es la única
-- forma de cambiar un item. Repetirla corrige: vale lo último que se dijo.
create function levanta.confirm_item(
  p_item uuid, p_name text, p_brand text default null, p_model text default null,
  p_catalog_item uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select i.org_id into v_org from levanta.item i where i.id = p_item;
  if not found or not private.is_member(v_org) then
    raise exception 'el equipo % no existe o fue borrado', p_item using errcode = '23503';
  end if;
  if not private.has_role(v_org, array['architect', 'admin']) then
    raise exception 'sin permiso para confirmar equipos' using errcode = '42501';
  end if;
  update levanta.item
  set name = p_name, brand = p_brand, model = p_model, catalog_item_id = p_catalog_item,
      confirmed_by = auth.uid(), confirmed_at = now()
  where id = p_item;
end
$$;

-- ── Borrar la pieza ──────────────────────────────────────────
-- Igual que en 20261222100000_levanta_schema.sql, y además anula sus trabajos y borra sus escaneos. Lo
-- que cuelga de un escaneo se va con él.
create or replace function levanta.purge_deleted_survey()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.job j set status = 'cancelled', finished_at = now()
  where j.status in ('queued', 'running')
    and j.id in (select s.job_id from levanta.scan s where s.survey_id = new.id);
  delete from levanta.scan s where s.survey_id = new.id;
  delete from levanta.survey_version v where v.survey_id = new.id;
  new.deleted_at := now();
  new.name := null;
  new.project_name := null;
  new.surveyed_on := null;
  return new;
end
$$;

-- ── Permisos ─────────────────────────────────────────────────
-- service_role es el rol de los workers (services/cad-worker). Entra al esquema solo por sus cuatro
-- funciones: no tiene permiso sobre ninguna tabla.
grant usage on schema levanta to service_role;

revoke all on function
  levanta.guard_new_scan(),
  levanta.guard_new_scale(),
  levanta.close_scan_of_job(),
  levanta.has_turn(levanta.scan, uuid, int),
  levanta.request_scan(uuid),
  levanta.confirm_item(uuid, text, text, text, uuid),
  levanta.start_scan(uuid, uuid, int),
  levanta.finish_scan(uuid, uuid, int, jsonb, text, text),
  levanta.load_scan_model(uuid, text),
  levanta.save_scan_model(uuid, text, text, numeric, jsonb)
from public, anon, authenticated, service_role;

grant execute on function
  levanta.request_scan(uuid),
  levanta.confirm_item(uuid, text, text, text, uuid)
to authenticated;

grant execute on function
  levanta.start_scan(uuid, uuid, int),
  levanta.finish_scan(uuid, uuid, int, jsonb, text, text),
  levanta.load_scan_model(uuid, text),
  levanta.save_scan_model(uuid, text, text, numeric, jsonb)
to service_role;

alter table levanta.scan enable row level security;
alter table levanta.scale_version enable row level security;
alter table levanta.scan_model enable row level security;
alter table levanta.item enable row level security;

grant select on levanta.scan, levanta.scale_version, levanta.item to authenticated;
grant select (id, org_id, scan_id, cache_key, model, built, created_at)
  on levanta.scan_model to authenticated;
grant insert (id, org_id, survey_id, photo_count) on levanta.scan to authenticated;
grant insert (id, org_id, scan_id, seq, scale_references, mm_per_unit, relative_error, provisional)
  on levanta.scale_version to authenticated;
grant insert (id, org_id, scan_id, box_id, kind, name, brand, model) on levanta.item to authenticated;
grant delete on levanta.item to authenticated;

create policy scan_select on levanta.scan
  for select to authenticated
  using (private.is_member(org_id));

create policy scan_insert on levanta.scan
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy scale_version_select on levanta.scale_version
  for select to authenticated
  using (private.is_member(org_id));

create policy scale_version_insert on levanta.scale_version
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy scan_model_select on levanta.scan_model
  for select to authenticated
  using (private.is_member(org_id));

create policy item_select on levanta.item
  for select to authenticated
  using (private.is_member(org_id));

create policy item_insert on levanta.item
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy item_delete on levanta.item
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

-- ── Archivos ─────────────────────────────────────────────────
-- El bucket acepta GLB, pero el modelo lo sube el servidor: una persona sigue subiendo solo lo de antes.
update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'model/gltf-binary')
where id = 'levanta';

create policy levanta_files_no_model on storage.objects
  as restrictive
  for insert to authenticated
  with check (
    bucket_id <> 'levanta'
    or (
      name !~* '\.glb$'
      and coalesce(metadata ->> 'mimetype', '') !~* '^\s*model/gltf'
    )
  );$arq$]);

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
