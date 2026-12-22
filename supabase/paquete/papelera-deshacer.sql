-- Deshace papelera-aplicar.sql. No es una migración.
--
-- Antes: volver a la versión de la app que no usa la papelera (si no, la lista de planos deja de cargar).
-- Después: pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- No borra ningún plano: los que estén en la papelera vuelven a la lista. El resultado dice cuántos.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261222140000') then
    raise exception 'La papelera no está aplicada. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261222140000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.project in access exclusive mode;
  perform set_config('arquiagent.back', (select count(*) from public.project where trashed_at is not null)::text, false);
end
$check$;

drop trigger project_stamp_trash on public.project;
drop function private.stamp_project_trash();

-- Igual que en 20261211120000_architect_settings_storage_limits.sql.
create or replace function private.guard_architect_project_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if private.has_role(old.org_id, array['architect'])
     and not private.has_role(old.org_id, array['operator', 'admin'])
     and (to_jsonb(new) - 'settings') is distinct from (to_jsonb(old) - 'settings') then
    raise exception 'el arquitecto solo puede cambiar project.settings (proyecto %)', old.id
      using errcode = '42501';
  end if;
  return new;
end
$$;

alter table public.project
  drop column trashed_by,
  drop column trashed_at;

delete from supabase_migrations.schema_migrations where version = '20261222140000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones; '
  || current_setting('arquiagent.back') || ' planos volvieron de la papelera a la lista' as resultado
from supabase_migrations.schema_migrations;
