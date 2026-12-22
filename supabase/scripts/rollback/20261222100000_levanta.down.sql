-- Deshace las tres de Levanta (20261222100000, 100100 y 100200). NO es una migración: se corre a mano.
-- Antes: sacar `levanta` de Settings > API > Exposed schemas, y vaciar y borrar el bucket `levanta`
-- desde el panel (Supabase no deja borrar filas de storage por SQL).
-- Se niega si ya hay levantamientos. Para seguir igual, en la misma transacción y antes de esto:
--   set local arquiagent.discard_levanta = 'yes';
-- Correr entero dentro de una transacción (begin; ... commit;).
set local lock_timeout = '5s';

do $$
begin
  if coalesce(current_setting('arquiagent.discard_levanta', true), '') <> 'yes'
     and exists (select 1 from levanta.survey) then
    raise exception 'ya hay levantamientos: respáldalos antes de deshacer';
  end if;
  if exists (select 1 from storage.buckets where id = 'levanta') then
    raise exception 'primero borra el bucket levanta desde el panel';
  end if;
end
$$;

drop policy if exists levanta_files_select on storage.objects;
drop policy if exists levanta_files_insert on storage.objects;
drop policy if exists levanta_files_delete on storage.objects;
drop function if exists private.levanta_can_add_file(text);
drop schema levanta cascade;

delete from supabase_migrations.schema_migrations
where version in ('20261222100000', '20261222100100', '20261222100200');
