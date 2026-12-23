-- Deshace etiquetas-aplicar.sql. No es una migración.
--
-- La app nueva sigue funcionando sin esto: calcula la etiqueta y deja de guardar componentes propios.
-- Pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Se niega si ya hay componentes con partes propias, porque se perderían.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261222170000') then
    raise exception 'Las etiquetas no están aplicadas. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261222170000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.catalog_item in access exclusive mode;
  if exists (select 1 from public.catalog_item where component is not null or build is not null) then
    raise exception 'Hay componentes propios guardados y se perderían sus partes. No se cambió nada.';
  end if;
end
$check$;

drop trigger catalog_item_guard_tag on public.catalog_item;
drop function private.guard_catalog_tag();

-- Las reglas de la tabla que miran estas columnas se van con ellas, salvo la que usa la función.
alter table public.catalog_item drop constraint catalog_item_tag;
alter table public.catalog_item
  drop column tag,
  drop column component,
  drop column build;
drop function private.catalog_tag(text, text, text);

delete from supabase_migrations.schema_migrations where version = '20261222170000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones' as resultado
from supabase_migrations.schema_migrations;
