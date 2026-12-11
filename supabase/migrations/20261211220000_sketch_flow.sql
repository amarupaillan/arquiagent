-- D51 · Versión simple: foto del croquis + explicación → plano propuesto → correcciones en palabras.
-- Migración nueva: no edita las anteriores.
--
-- 1. El arquitecto crea sus planos (cada plano es un `project`). Nombre, cliente y borrar siguen
--    igual que en D34.
-- 2. La respuesta de la IA se guarda como `proposal` con la sesión de quien pidió la lectura: la app
--    corre sin service_role. Nace siempre `pending`; decidirla sigue siendo de una persona.
-- 3. `learned_note`: lo que el arquitecto le enseñó a la IA. Lo guarda una persona con un toque;
--    la IA solo lo sugiere.

-- ── 1. Crear planos ───────────────────────────────────────────────────────────
create policy project_insert_architect on public.project
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and created_by = (select auth.uid())
  );

-- ── 2. Propuesta de lectura ───────────────────────────────────────────────────
-- Medidas leídas, supuestos, preguntas y avisos, para mostrarlos junto al plano.
alter table public.proposal
  add column details jsonb not null default '{}',
  add constraint proposal_details_object check (jsonb_typeof(details) = 'object');

create index proposal_intent_idx on public.proposal (intent_id);

grant select (details) on public.proposal to authenticated;
-- Sin status, decided_by, decided_at, final_ops, resulting_revision_id ni cost_usd: al crearla no se
-- puede decidir, ni decir que ya se aplicó, ni inventar un costo.
grant insert (org_id, project_id, revision_id, intent_id, source, ops, question, reading, details,
              model, latency_ms)
  on public.proposal to authenticated;

create policy proposal_insert_sketch on public.proposal
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and source = 'sketch'
    and status = 'pending'
    and exists (
      select 1 from public.intent i
      where i.id = intent_id
        and i.project_id = proposal.project_id
        and i.revision_id = proposal.revision_id
        and i.created_by = (select auth.uid())
    )
  );

-- ── 3. Lo que aprendió ────────────────────────────────────────────────────────
create table public.learned_note (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  text text not null,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (length(btrim(text)) between 1 and 240)
);

create index learned_note_org_idx on public.learned_note (org_id, created_at);

alter table public.learned_note enable row level security;
revoke all on public.learned_note from anon, authenticated, agent_role;
grant select, insert, update, delete on public.learned_note to service_role;
grant select, delete on public.learned_note to authenticated;
grant insert (org_id, text, created_by) on public.learned_note to authenticated;

create policy learned_note_select on public.learned_note
  for select to authenticated
  using (private.is_member(org_id));

create policy learned_note_insert_architect on public.learned_note
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and created_by = (select auth.uid())
  );

create policy learned_note_delete_architect on public.learned_note
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));
