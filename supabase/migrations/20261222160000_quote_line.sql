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
