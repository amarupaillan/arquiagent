-- Deshace TODO lo de aplicar.sql y deja la base como el 2026-12-22. No es una migración.
--
-- Antes: volver a la versión anterior de la app; sacar `levanta` de los esquemas visibles de la API, si
-- se agregó (si no, la API deja de responder); y borrar el bucket `levanta` desde el panel (Supabase no deja borrarlo por SQL).
-- Después: pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Se niega a correr si ya hay productos, búsquedas, correcciones o levantamientos, porque los borraría.
-- Si de verdad hay que botarlos, con respaldo hecho, cambiar 'no' por 'si' en la línea siguiente al begin.

begin;
set local arquiagent.discard = 'no';
set local lock_timeout = '5s';

do $check$
begin
  if to_regclass('public.correction') is null then
    raise exception 'El paquete no está aplicado. No se cambió nada.';
  end if;
  -- Nadie escribe entre la revisión de abajo y el borrado.
  lock table public.correction, public.library_search, public.catalog_item, public.asset,
    public.source_allowlist, levanta.survey in access exclusive mode;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261222130000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  if exists (select 1 from storage.buckets where id = 'levanta') then
    raise exception 'Primero borra el bucket levanta desde el panel. No se cambió nada.';
  end if;
  if current_setting('arquiagent.discard') <> 'si'
     and (exists (select 1 from public.correction)
          or exists (select 1 from public.library_search)
          or exists (select 1 from public.catalog_item)
          or exists (select 1 from public.asset)
          or exists (select 1 from public.source_allowlist)
          or exists (select 1 from levanta.survey)) then
    raise exception 'Ya hay datos nuevos y se perderían. No se cambió nada.';
  end if;
end
$check$;

-- 20261222130000_correction
drop table public.correction;
drop function private.expire_corrections();

-- 20261222120000_library_fixes
alter table private.agent_org_binding disable row level security;
drop policy agent_catalog_item_insert on public.catalog_item;
create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
    and confirmed_by is null
  );
create or replace function private.guard_confirmed_catalog()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'confirmed' then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;

-- 20261222110000_library
drop table public.library_search;
drop policy source_allowlist_insert_architect on public.source_allowlist;
drop policy source_allowlist_update_architect on public.source_allowlist;
drop policy source_allowlist_delete_architect on public.source_allowlist;
alter table public.source_allowlist
  drop constraint source_allowlist_domain,
  drop column name;
drop policy storage_insert_library on storage.objects;
update storage.buckets set file_size_limit = null where id = 'assets';
drop policy asset_insert_architect on public.asset;
drop policy catalog_item_delete_draft on public.catalog_item;
drop policy catalog_item_insert_architect on public.catalog_item;
revoke delete on public.catalog_item from authenticated;
alter table public.catalog_item
  drop constraint catalog_item_dims_mm,
  drop constraint catalog_item_source_key,
  drop constraint catalog_item_photo_fkey,
  drop column name,
  drop column family,
  drop column mount,
  drop column photo_asset_id,
  drop column dims_source,
  drop column source_key,
  drop column created_by;
alter table public.asset
  drop constraint asset_id_org_key,
  drop column license_url;

-- 20261222100000 a 100200, Levanta
drop policy levanta_files_select on storage.objects;
drop policy levanta_files_insert on storage.objects;
drop policy levanta_files_delete on storage.objects;
drop function private.levanta_can_add_file(text);
drop schema levanta cascade;

delete from supabase_migrations.schema_migrations
where version in ('20261222100000', '20261222100100', '20261222100200',
                  '20261222110000', '20261222120000', '20261222130000');

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones' as resultado
from supabase_migrations.schema_migrations;
