-- ════════════════════════════════════════════════════════════════════════════
-- PROPUESTA. NO ESTÁ APLICADA en ninguna base y NO es una migración.
-- Hoy las correcciones se guardan en archivos locales (apps/web/lib/corrections/store.ts).
-- Antes de usarla: aprobarla, pasarla a supabase/migrations con su fecha, sumar sus pruebas en
-- supabase/tests, regenerar los tipos y recién entonces escribir una implementación de
-- CorrectionStore sobre la tabla.
-- ════════════════════════════════════════════════════════════════════════════
--
-- `correction`: qué pidió la persona, qué entendió la IA y cómo terminó. Una fila por pedido, con la
-- misma forma que `Correction` de packages/plan-contract/src/corrections.ts. La app valida el detalle
-- de cada jsonb con ese contrato; la base cuida quién, de qué organización y qué se puede cambiar.
--
-- Por decidir: `project_id` apunta a `project`. Si Levanta guarda sus levantamientos en otra tabla,
-- esa referencia tiene que cambiar antes de aplicar esto.

create table public.correction (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  project_id uuid not null references public.project on delete cascade,
  user_id uuid not null references auth.users,
  app text not null check (app in ('arquiagent', 'levanta')),
  at timestamptz not null default now(),
  surface text not null
    check (surface in ('sketch', 'plan', 'section', 'scene', 'texture', 'render')),
  asked jsonb not null,
  context jsonb not null,
  agent jsonb not null,
  cost jsonb,
  outcome text not null default 'pending'
    check (outcome in ('pending', 'accepted', 'corrected', 'undone', 'answered', 'abandoned')),
  wrong text
    check (wrong in ('piece', 'direction', 'distance', 'unit', 'reading', 'symbol', 'vocabulary',
                     'geometry', 'asked_too_much', 'should_have_asked')),
  final jsonb,
  constraint correction_shapes check (
    jsonb_typeof(asked) = 'object'
    and jsonb_typeof(context) = 'object'
    and jsonb_typeof(agent) = 'object'
    and (cost is null or jsonb_typeof(cost) = 'object')
    and (final is null or jsonb_typeof(final) = 'object')
  ),
  -- Frases y órdenes, no archivos: un tope evita que una fila crezca sin control.
  constraint correction_size check (
    octet_length(asked::text) + octet_length(context::text) + octet_length(agent::text)
      + coalesce(octet_length(final::text), 0) <= 262144
  )
);

comment on table public.correction is
  'Lo que se pidió, lo que se entendió y cómo terminó. Trae frases de proyectos: mismo cuidado que intent.';

-- Buscar parecidas: siempre por organización y superficie, de la más nueva a la más vieja, y nunca las
-- que quedaron sin desenlace.
create index correction_similar_idx on public.correction (org_id, surface, at desc)
  where outcome not in ('pending', 'abandoned');
-- Claves foráneas: sin índice, borrar un plano o una cuenta recorre toda la tabla.
create index correction_project_idx on public.correction (project_id);
create index correction_user_idx on public.correction (user_id);

-- El proyecto tiene que ser de la misma organización que la fila (función de W09).
create trigger correction_same_org_refs
  before insert or update on public.correction
  for each row execute function private.enforce_same_org_refs();

-- ── Permisos ──────────────────────────────────────────────────────────────────
alter table public.correction enable row level security;
revoke all on public.correction from anon, authenticated, agent_role;
grant select, insert, update, delete on public.correction to service_role;

grant select on public.correction to authenticated;
-- Sin outcome, wrong ni final: nace pendiente, no se puede inventar que alguien la aceptó.
grant insert (id, org_id, project_id, user_id, app, at, surface, asked, context, agent, cost)
  on public.correction to authenticated;
-- Lo pedido y lo entendido no se reescriben: solo se anota cómo terminó.
grant update (outcome, wrong, final) on public.correction to authenticated;

create policy correction_select on public.correction
  for select to authenticated
  using ((select private.is_member(org_id)));

create policy correction_insert_architect on public.correction
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.has_role(org_id, array['architect', 'admin']))
  );

create policy correction_update_architect on public.correction
  for update to authenticated
  using ((select private.has_role(org_id, array['architect', 'admin'])))
  with check ((select private.has_role(org_id, array['architect', 'admin'])));

-- Borrar: solo el servidor, al borrar el plano o la organización. No hay política para nadie más.
