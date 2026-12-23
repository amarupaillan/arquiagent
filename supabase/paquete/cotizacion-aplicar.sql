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
        is distinct from array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000'] then
    raise exception 'La base no está como se esperaba: falta aplicar antes papelera-aplicar.sql, o la cotización ya está aplicada. No se cambió nada.';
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
-- Cotización conectada al plano (docs/partes/lista-y-cotizacion.md).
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
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261222160000', 'quote_line', array[$arq$-- Cotización conectada al plano (docs/partes/lista-y-cotizacion.md).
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
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));$arq$]);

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
