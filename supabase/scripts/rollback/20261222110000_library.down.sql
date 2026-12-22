-- Deshace 20261222110000_library.sql. NO es una migración: se corre a mano, con respaldo hecho.
-- Borra las búsquedas y las columnas nuevas (nombre, familia, foto, origen de las medidas).
-- Se niega si ya hay datos de la librería. Para seguir igual, en la misma transacción y antes de esto:
--   set local arquiagent.discard_library = 'yes';
-- Correr entero dentro de una transacción (begin; ... commit;).
set local lock_timeout = '5s';

do $$
begin
  if coalesce(current_setting('arquiagent.discard_library', true), '') <> 'yes'
     and (exists (select 1 from public.library_search)
          or exists (select 1 from public.catalog_item where source_key is not null or name is not null)
          or exists (select 1 from public.asset where license_url is not null)) then
    raise exception 'la librería ya tiene datos: respáldalos antes de deshacer';
  end if;
end
$$;

drop table public.library_search;

drop policy source_allowlist_insert_architect on public.source_allowlist;
alter table public.source_allowlist drop constraint source_allowlist_domain;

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

delete from supabase_migrations.schema_migrations where version = '20261222110000';
