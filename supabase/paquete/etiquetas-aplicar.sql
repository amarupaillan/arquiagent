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
        is distinct from array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000', '20261222160000'] then
    raise exception 'La base no está como se esperaba: falta aplicar antes cotizacion-aplicar.sql, o las etiquetas ya están aplicadas. No se cambió nada.';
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

-- ════ 20261222170000_library_tags.sql ════
-- Etiquetas de la librería y componentes propios. Contrato: docs/partes/libreria-etiquetas.md.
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
grant insert (tag, component, build) on public.catalog_item to authenticated;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222170000', 'library_tags', array[$arq$-- Etiquetas de la librería y componentes propios. Contrato: docs/partes/libreria-etiquetas.md.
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
grant insert (tag, component, build) on public.catalog_item to authenticated;$arq$]);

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
