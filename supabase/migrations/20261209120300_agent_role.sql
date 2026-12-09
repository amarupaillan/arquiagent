-- W09 · Rol de agentes (agent_role, usado por arquiagent-mcp).
-- Lectura amplia dentro de su organización. Escritura solo en: proposal, asset, catalog_item,
-- job y agent_action_log. Sin UPDATE/DELETE en ninguna tabla. Sin revision, membership ni budget.
-- Aprobar revisiones: imposible por grants (sin UPDATE en revision), por RLS (sin política) y por
-- disparador (exige auth.uid() con rol architect/admin, y un agente no tiene sesión de usuario).
--
-- La organización del agente la fija el servidor de arquiagent-mcp, en cada sesión:
--   select set_config('app.org_id', '<org uuid>', false);
-- Sin ese valor, private.agent_org_id() es null y ninguna política devuelve filas (falla cerrado).
-- Límite de confianza: quien tenga la contraseña del login del agente puede fijar otro app.org_id.
-- Por eso el mecanismo definitivo (tabla de tokens por organización) queda como decisión pendiente.

alter role agent_role nosuperuser nobypassrls nocreatedb nocreaterole;

-- ── Lectura amplia en su organización (sin membership ni budget) ──
grant select on
  public.org,
  public.project,
  public.revision,
  public.stroke,
  public.intent,
  public.proposal,
  public.asset,
  public.catalog_item,
  public.source_allowlist,
  public.job,
  public.agent_task,
  public.agent_action_log,
  public.render_batch,
  public.render_job,
  public.cost_ledger
to agent_role;

-- ── Escritura mínima ─────────────────────────────────────────
grant insert on public.proposal, public.asset, public.catalog_item, public.job, public.agent_action_log to agent_role;
grant usage on sequence public.agent_action_log_id_seq to agent_role;

-- ── Políticas de lectura: solo su organización ───────────────
create policy agent_org_select on public.org
  for select to agent_role
  using (id = private.agent_org_id());

create policy agent_project_select on public.project
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_revision_select on public.revision
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_stroke_select on public.stroke
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_intent_select on public.intent
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_proposal_select on public.proposal
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_asset_select on public.asset
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_catalog_item_select on public.catalog_item
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_source_allowlist_select on public.source_allowlist
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_job_select on public.job
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_agent_task_select on public.agent_task
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_action_log_select on public.agent_action_log
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_render_batch_select on public.render_batch
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_render_job_select on public.render_job
  for select to agent_role
  using (org_id = private.agent_org_id());

create policy agent_cost_ledger_select on public.cost_ledger
  for select to agent_role
  using (org_id = private.agent_org_id());

-- ── Políticas de escritura: solo su organización y estados permitidos ──
create policy agent_proposal_insert on public.proposal
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'pending'
    and source like 'agent:%'
  );

create policy agent_asset_insert on public.asset
  for insert to agent_role
  with check (org_id = private.agent_org_id());

create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
  );

create policy agent_job_insert on public.job
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'queued'
    and attempts = 0
  );

create policy agent_action_log_insert on public.agent_action_log
  for insert to agent_role
  with check (org_id = private.agent_org_id());

-- Vistas de costos: el agente no las usa; si las necesita, lee cost_ledger (ya concedido).
