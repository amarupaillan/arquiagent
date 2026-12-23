-- Deshace etapa-0-aplicar.sql. No es una migración.
--
-- Pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Borra los precios puestos a mano en las cotizaciones; el resultado dice cuántas líneas eran. No toca
-- planos, y la app sigue funcionando sin esto. Los originales DWFx y SVG ya guardados se quedan.
-- Se niega si ya hay componentes con partes propias, porque se perderían.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version in ('20261222160000', '20261222170000', '20261223120000')) <> 3 then
    raise exception 'La etapa 0 no está aplicada completa. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261223120000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.catalog_item, public.quote_line in access exclusive mode;
  if exists (select 1 from public.catalog_item where component is not null or build is not null) then
    raise exception 'Hay componentes propios guardados y se perderían sus partes. No se cambió nada.';
  end if;
  perform set_config('arquiagent.lines', (select count(*) from public.quote_line)::text, false);
end
$check$;

-- 3. Planos importados
update storage.buckets
set allowed_mime_types = array_remove(array_remove(allowed_mime_types, 'model/vnd.dwfx+xps'), 'image/svg+xml')
where id = 'sources';

-- 2. Etiquetas
drop trigger catalog_item_guard_tag on public.catalog_item;
drop function private.guard_catalog_tag();
-- Las reglas de la tabla que miran estas columnas se van con ellas, salvo la que usa la función.
alter table public.catalog_item drop constraint catalog_item_tag;
alter table public.catalog_item
  drop column tag,
  drop column component,
  drop column build;
drop function private.catalog_tag(text, text, text);

-- 1. Cotización
drop table public.quote_line;
drop function private.stamp_quote_line();

delete from supabase_migrations.schema_migrations
where version in ('20261222160000', '20261222170000', '20261223120000');

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones; se borraron '
  || current_setting('arquiagent.lines') || ' líneas con precio puesto a mano' as resultado
from supabase_migrations.schema_migrations;
