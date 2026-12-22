-- Correcciones: qué pidió la persona, qué entendió la IA y cómo terminó. De ahí aprende a entenderlo.
-- Reemplaza a docs/pendientes/correction-table.sql. Una fila por pedido, con la misma forma que
-- `Correction` de packages/plan-contract/src/corrections.ts: la app valida el detalle de cada jsonb con
-- ese contrato; la base cuida quién, de qué organización, qué se puede cambiar y cuánto dura.
--
-- Solo ArquiAgent. Levanta guarda lo suyo en su propio esquema: si algún día anota correcciones, van en
-- una tabla de `levanta` atada a sus piezas, no aquí.

set local lock_timeout = '5s';

create table public.correction (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  project_id uuid not null references public.project on delete cascade,
  -- Son frases de una persona: si se borra su cuenta, se van con ella. Quien ya hizo planos no se puede
  -- borrar (W09): a esa persona se le quita la membresía, y sus frases vencen al año.
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  app text not null default 'arquiagent' check (app = 'arquiagent'),
  at timestamptz not null default now(),
  surface text not null
    check (surface in ('sketch', 'plan', 'section', 'scene', 'texture', 'render')),
  asked jsonb not null check (jsonb_typeof(asked) = 'object'),
  context jsonb not null check (jsonb_typeof(context) = 'object'),
  agent jsonb not null check (jsonb_typeof(agent) = 'object'),
  cost jsonb check (jsonb_typeof(cost) = 'object'),
  outcome text not null default 'pending'
    check (outcome in ('pending', 'accepted', 'corrected', 'undone', 'answered', 'abandoned')),
  wrong text
    check (wrong in ('piece', 'direction', 'distance', 'unit', 'reading', 'symbol', 'vocabulary',
                     'geometry', 'asked_too_much', 'should_have_asked')),
  final jsonb check (jsonb_typeof(final) = 'object'),
  -- Frases y órdenes, no archivos. El tope de la app es menor (MAX_RECORD_BYTES, 100 kB).
  constraint correction_size check (
    octet_length(asked::text) + octet_length(context::text) + octet_length(agent::text)
      + coalesce(octet_length(final::text), 0) <= 262144
  )
);

comment on table public.correction is
  'Lo que se pidió, lo que se entendió y cómo terminó. Trae frases de proyectos: mismo cuidado que intent.';

-- Buscar parecidas y borrar lo vencido: siempre por organización.
create index correction_org_idx on public.correction (org_id, surface, at desc);
-- Claves foráneas: sin índice, borrar un plano o una cuenta recorre toda la tabla.
create index correction_project_idx on public.correction (project_id);
create index correction_user_idx on public.correction (user_id);

-- El plano tiene que ser de la misma organización que la fila (función de W09).
create trigger correction_same_org_refs
  before insert or update on public.correction
  for each row execute function private.enforce_same_org_refs();

-- Un año, igual que RETENTION_DAYS en la app: alcanza para que un proyecto enseñe al siguiente y no se
-- guardan frases para siempre. Se borra al anotar una nueva, sin trabajos programados; mientras tanto,
-- la política de lectura ya no la muestra.
create function private.expire_corrections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.correction c
  where c.org_id = new.org_id and c.at < now() - interval '365 days';
  return null;
end
$$;

revoke all on function private.expire_corrections() from public, anon, authenticated, service_role;

create trigger correction_expire
  after insert on public.correction
  for each row execute function private.expire_corrections();

-- ── Permisos ─────────────────────────────────────────────────
alter table public.correction enable row level security;
revoke all on public.correction from anon, authenticated, agent_role;
grant select, insert, update, delete on public.correction to service_role;

-- Sin `cost`: los costos no los ve cualquiera (igual que proposal.cost_usd). La app pide las columnas.
grant select (id, org_id, project_id, user_id, app, at, surface, asked, context, agent, outcome, wrong, final)
  on public.correction to authenticated;
grant delete on public.correction to authenticated;
-- Nace pendiente, y el autor y la hora los pone la base.
grant insert (id, org_id, project_id, surface, asked, context, agent, cost)
  on public.correction to authenticated;
-- Lo pedido y lo entendido no se reescriben: solo se anota cómo terminó. Lo puede anotar cualquier
-- arquitecto o admin de la organización, porque uno puede deshacer en el plano lo que pidió el otro.
grant update (outcome, wrong, final) on public.correction to authenticated;

create policy correction_select on public.correction
  for select to authenticated
  using (private.is_member(org_id) and at >= now() - interval '365 days');

create policy correction_insert_architect on public.correction
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy correction_update_architect on public.correction
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (private.has_role(org_id, array['architect', 'admin']) and outcome <> 'pending');

-- Olvidar lo aprendido, igual que learned_note.
create policy correction_delete_architect on public.correction
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));
