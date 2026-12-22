-- D57 · Papelera de planos: el plano sale de la lista y se puede recuperar. No se borra nada.
--
-- Marcar:     update project set trashed_at = now() where id = …
-- Recuperar:  update project set trashed_at = null  where id = …
--
-- La fecha y la persona las pone la base. Pueden arquitecto, operador y admin de la organización, con
-- las políticas de edición que ya existen; borrar para siempre sigue siendo de operator y admin (D34).
-- La base no esconde nada: quien ve el plano también lo ve en la papelera, y la app filtra su lista por
-- `trashed_at is null`. Versiones, fotos y propuestas quedan como están, sin vencimiento.
--
-- Bloqueo breve sobre public.project y auth.users. Si la app está ocupada, falla sin dejar nada a medias.

set local lock_timeout = '5s';

alter table public.project
  add column trashed_at timestamptz,
  add column trashed_by uuid references auth.users on delete set null;

comment on column public.project.trashed_at is 'Desde cuándo está en la papelera. null: está en la lista.';
comment on column public.project.trashed_by is
  'Quién lo mandó a la papelera. null: está en la lista, lo hizo el servidor o esa cuenta ya no existe.';

-- Solo la fecha: con sesión de persona no se escribe `trashed_by` ni nace un plano en la papelera.
grant update (trashed_at) on public.project to authenticated;

create function private.stamp_project_trash()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.trashed_at is null then
    new.trashed_by := null;
  elsif old.trashed_at is null then
    new.trashed_at := now();
    new.trashed_by := auth.uid();
  else
    -- Ya estaba: valen la primera fecha y la primera persona.
    new.trashed_at := old.trashed_at;
    new.trashed_by := old.trashed_by;
  end if;
  return new;
end
$$;

revoke all on function private.stamp_project_trash() from public, anon, authenticated, service_role;

create trigger project_stamp_trash
  before update of trashed_at on public.project
  for each row execute function private.stamp_project_trash();

-- La guarda de D34 dejaba al arquitecto cambiar solo `settings`: ahora también `trashed_at`. `trashed_by`
-- no: la guarda corre antes que project_stamp_trash (orden por nombre), así que solo ve lo que pidió la
-- persona, no lo que pone la base.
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
     and (to_jsonb(new) - array['settings', 'trashed_at'])
         is distinct from (to_jsonb(old) - array['settings', 'trashed_at']) then
    raise exception 'el arquitecto solo puede cambiar project.settings y la papelera (proyecto %)', old.id
      using errcode = '42501';
  end if;
  return new;
end
$$;
