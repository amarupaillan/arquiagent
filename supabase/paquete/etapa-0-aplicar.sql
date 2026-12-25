-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
-- SOLO AGREGA. Trae tres cambios:
--   1. Cotización: una tabla nueva para los precios que se ponen a mano.
--   2. Etiquetas de la librería: columnas nuevas. A cada producto guardado le anota de dónde salió, y
--      desde ahí los de marca no se pueden modificar.
--   3. Planos importados: se acepta guardar también el original en DWFx y SVG.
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
  from unnest(array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000']) as needed
  where needed not in (select version from supabase_migrations.schema_migrations);
  if v_missing is not null then
    raise exception 'Faltan cambios anteriores (%): se pega primero aplicar.sql y después papelera-aplicar.sql. No se cambió nada.', v_missing;
  end if;
  select string_agg(version, ', ' order by version) into v_other
  from supabase_migrations.schema_migrations
  where version > '20261222140000' and version not in ('20261222160000', '20261222170000', '20261223120000');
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

-- ════ 20261222160000_quote_line.sql ════
do $arq_run$
declare
  v_sql text := $arq$-- Cotización conectada al plano (docs/partes/lista-y-cotizacion.md).
--
-- La lista de equipos no se guarda: sale de la versión del plano cada vez. Aquí va solo lo que pone una
-- persona en una línea: su precio neto en pesos, y si se compra o se fabrica.
--
-- Solo agrega una tabla de `public`. No toca las que existen ni el esquema `levanta`. Va aparte de
-- project.settings porque agent_role lee esa columna y los precios no son para los agentes (D48).

set local lock_timeout = '5s';

create table public.quote_line (
  project_id uuid not null references public.project on delete cascade,
  org_id uuid not null references public.org on delete cascade,
  -- Qué pieza es: el producto de la librería, o su nombre con sus medidas (apps/web/lib/quote/lines.ts).
  line_key text not null check (length(line_key) between 1 and 400),
  -- Neto, en pesos. null: vale el de la librería.
  unit_price integer check (unit_price between 0 and 1000000000),
  -- null: el grupo que le toca por lo que es.
  line_group text check (line_group in ('buy', 'make')),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (project_id, line_key)
);

comment on table public.quote_line is
  'Precio y grupo que una persona puso en una línea de la cotización de un plano. La lista sale del plano.';

create index quote_line_org_idx on public.quote_line (org_id);
create index quote_line_updated_by_idx on public.quote_line (updated_by);

-- El plano tiene que ser de la misma organización que la fila (función de W09).
create trigger quote_line_same_org_refs
  before insert or update on public.quote_line
  for each row execute function private.enforce_same_org_refs();

-- Quién y cuándo lo pone la base. Al borrar una cuenta solo se vacía el autor: ahí no hay que firmar.
create function private.stamp_quote_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end
$$;

revoke all on function private.stamp_quote_line() from public, anon, authenticated, service_role;

create trigger quote_line_stamp
  before insert or update of unit_price, line_group on public.quote_line
  for each row execute function private.stamp_quote_line();

-- ── Permisos ─────────────────────────────────────────────────
alter table public.quote_line enable row level security;
revoke all on public.quote_line from anon, authenticated, agent_role;
grant select, insert, update, delete on public.quote_line to service_role;
grant select on public.quote_line to authenticated;
-- La app guarda con `upsert`, que reescribe también las columnas de la clave.
grant insert (project_id, org_id, line_key, unit_price, line_group),
      update (project_id, org_id, line_key, unit_price, line_group)
  on public.quote_line to authenticated;

create policy quote_line_select on public.quote_line
  for select to authenticated
  using (private.is_member(org_id));

create policy quote_line_insert on public.quote_line
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

create policy quote_line_update on public.quote_line
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'operator', 'admin']))
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261222160000') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('20261222160000', 'quote_line', array[v_sql]);
end
$arq_run$;

-- ════ 20261222170000_library_tags.sql ════
do $arq_run$
declare
  v_sql text := $arq$-- Etiquetas de la librería y componentes propios. Contrato: docs/partes/libreria-etiquetas.md.
-- Va después de 20261222140000_project_trash.sql. La 20261222150000 está reservada para las cuentas de
-- proveedores; no comparten nada y pueden ir en cualquier orden.
--
-- `tag` dice de dónde salió un producto, y por eso si se puede cambiar:
--   certified  del sitio de un fabricante, con su marca: no se modifica
--   file       un archivo 3D sin marca
--   own        componente que hizo una persona
--   ai         componente que generó la IA
-- Las piezas genéricas (`base`) viven en el código y no se guardan aquí.
--
-- La etiqueta sale del origen (`source_key`, que nadie puede cambiar después de guardar). La app no
-- elige entre "de marca" y "propio": si pide una que no calza, la base la rechaza.

set local lock_timeout = '5s';

-- ── 1. Columnas ──────────────────────────────────────────────
alter table public.catalog_item
  add column tag text,
  -- Las mismas formas que `Equipment.component` y `Equipment.build` del plano. El detalle lo valida la app.
  add column component jsonb,
  add column build jsonb;

comment on column public.catalog_item.tag is
  'De dónde salió: certified (de marca, no se modifica), file, own o ai. La pone la base según source_key.';

-- ── 2. La regla ──────────────────────────────────────────────
-- Es la misma de `tagFor` en apps/web/lib/library/tags.ts. null: es un componente propio, y si lo hizo
-- una persona o la IA lo dice quien lo guarda.
create function private.catalog_tag(p_source_key text, p_source_url text, p_brand text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_source_key like 'own:%' then null
    when p_source_key like 'web:%'
      and length(btrim(coalesce(p_brand, ''))) > 0
      and lower(substring(p_source_url from '^https?://([^/?#]+)'))
        = lower(substring(p_source_key from '^web:https?://([^/?#]+)'))
      then 'certified'
    else 'file'
  end
$$;

revoke all on function private.catalog_tag(text, text, text) from public;
-- La usa una regla de la tabla, que corre con los permisos de quien guarda.
grant execute on function private.catalog_tag(text, text, text)
  to authenticated, agent_role, service_role;

-- ── 3. Lo que ya estaba ──────────────────────────────────────
-- Un producto confirmado no admite cambios: la guarda se aparta solo para poner la etiqueta.
alter table public.catalog_item disable trigger catalog_item_guard_confirmed;
update public.catalog_item
  set tag = coalesce(private.catalog_tag(source_key, source_url, brand), 'own');
alter table public.catalog_item enable trigger catalog_item_guard_confirmed;

alter table public.catalog_item
  -- Con `not null` la app tendría que mandarla siempre: aquí basta con que la base nunca la deje vacía.
  add constraint catalog_item_tag check (
    tag is not null
    and case
      when private.catalog_tag(source_key, source_url, brand) is null then tag in ('own', 'ai')
      else tag = private.catalog_tag(source_key, source_url, brand)
    end
  ),
  -- Un componente propio no se hace pasar por uno de marca, y siempre dice sus medidas.
  add constraint catalog_item_own check (
    tag not in ('own', 'ai')
    or (brand is null and model is null and source_url is null
        and dims_mm is not null and name is not null)
  ),
  -- Solo lo propio tiene partes cambiadas.
  add constraint catalog_item_parts check (
    tag in ('own', 'ai') or (component is null and build is null)
  ),
  add constraint catalog_item_component check (
    component is null
    or (
      jsonb_typeof(component) = 'object'
      and coalesce(jsonb_typeof(component -> 'parts') = 'object', false)
      and octet_length(component::text) <= 65536
    )
  ),
  add constraint catalog_item_build check (
    build is null
    or (jsonb_typeof(build) = 'object' and octet_length(build::text) <= 1024)
  );

-- ── 4. Etiqueta puesta por la base, y lo que no cambia ───────
create function private.guard_catalog_tag()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Quien no la dice (la app anterior, un agente) recibe la que corresponde.
    new.tag := coalesce(new.tag, private.catalog_tag(new.source_key, new.source_url, new.brand), 'own');
    return new;
  end if;
  if new.tag is distinct from old.tag or new.source_key is distinct from old.source_key then
    raise exception 'la etiqueta y el origen de un producto no se cambian' using errcode = '42501';
  end if;
  if old.tag = 'file' then
    return new;
  end if;
  -- De marca: solo se completan las medidas si la página no las decía. Propio: otra medida u otra parte
  -- es otro componente, y va en uno nuevo.
  if new.brand is distinct from old.brand
     or new.model is distinct from old.model
     or new.category is distinct from old.category
     or new.mount is distinct from old.mount
     or new.source_url is distinct from old.source_url
     or new.component is distinct from old.component
     or new.build is distinct from old.build
     or (old.dims_mm is not null and new.dims_mm is distinct from old.dims_mm)
     or (old.tag = 'certified' and new.name is distinct from old.name) then
    raise exception 'el producto % no se modifica (%)', old.id, old.tag using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function private.guard_catalog_tag() from public, anon, authenticated, service_role;

create trigger catalog_item_guard_tag
  before insert or update on public.catalog_item
  for each row execute function private.guard_catalog_tag();

-- ── 5. Permisos ──────────────────────────────────────────────
-- Se dicen al guardar y no después: no hay permiso para cambiarlos. Leerlos ya lo permite la tabla, solo
-- a la organización. Quien solo mira no guarda (políticas de W09 y de la librería).
grant insert (tag, component, build) on public.catalog_item to authenticated;$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261222170000') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('20261222170000', 'library_tags', array[v_sql]);
end
$arq_run$;

-- ════ 20261223120000_sources_dwfx_svg.sql ════
do $arq_run$
declare
  v_sql text := $arq$-- Aditiva: el bucket `sources` acepta también los originales DWFx y SVG de un plano importado.
-- Sin ella el plano se crea igual, pero no queda guardada la copia del archivo (lib/imports/create.ts).
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct kind order by kind)
  from unnest(allowed_mime_types || array['model/vnd.dwfx+xps', 'image/svg+xml']) as kind
)
where id = 'sources' and allowed_mime_types is not null;$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261223120000') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('20261223120000', 'sources_dwfx_svg', array[v_sql]);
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
