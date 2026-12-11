-- W09 · Rol de agentes (agent_role, usado por arquiagent-mcp).
-- Lectura amplia dentro de su organización. Escritura solo en columnas y estados acotados:
--   proposal           columnas de propuesta; sin decisión, sin costo, sin revisión resultante
--   asset              siempre provisional = true; licencia de lista cerrada
--   catalog_item       solo borrador, sin confirmar
--   job                solo tipos permitidos, en cola; attempts y max_attempts los fija el esquema
--   agent_action_log   registro de acciones
-- Sin UPDATE ni DELETE en ninguna tabla. Sin revision, membership ni budget.
-- Aprobar revisiones: imposible por grants (sin UPDATE en revision), por RLS (sin política) y por
-- disparador (exige auth.uid() con rol architect/admin; un login de agente no tiene uid).
--
-- La organización del agente la fija el vínculo login -> organización (private.agent_org_binding).
-- No depende de GUC ni de set_config. Ver supabase/README.md.

-- Supabase (local y nube) no da superusuario al rol que corre migraciones, y desde Postgres 16
-- solo un superusuario puede escribir SUPERUSER/BYPASSRLS en ALTER ROLE, incluso para quitarlos
-- (SQLSTATE 42501). En vez de ALTER ROLE, se verifica que agent_role no tenga atributos peligrosos.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'agent_role'
      and (rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)
  ) then
    raise exception 'agent_role tiene atributos peligrosos (superuser, bypassrls, createdb, createrole o replication)';
  end if;
end
$$;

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

-- ── Escritura: solo columnas explícitas ──────────────────────
grant insert (org_id, project_id, revision_id, intent_id, source, ops, question, reading, confidence, model, latency_ms)
  on public.proposal to agent_role;
grant insert (org_id, kind, name, source_url, license, attribution, storage_path, sha256, meta, provisional, fetched_at)
  on public.asset to agent_role;
grant insert (org_id, category, brand, model, sku, dims_mm, requirements, price, datasheet_asset_id,
              model_asset_id, source_url) on public.catalog_item to agent_role;
grant insert (org_id, project_id, type, payload, idem_key) on public.job to agent_role;
grant insert (org_id, agent, tool, args, result_summary) on public.agent_action_log to agent_role;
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

-- ── Políticas de escritura ───────────────────────────────────
-- Propuestas: siempre pendientes, de un agente. Las columnas de decisión no están en el grant.
create policy agent_proposal_insert on public.proposal
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'pending'
    and source like 'agent:%'
  );

-- Assets: el agente solo registra borradores provisionales, con licencia de lista cerrada.
-- Confirmar un asset (provisional = false) lo hace un operador.
create policy agent_asset_insert on public.asset
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and provisional = true
    and license in ('CC0', 'CC-BY-4.0', 'manufacturer')
  );

create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
    and confirmed_by is null
  );

-- Jobs: tipos de la lista de PLAN A14 que un agente puede encolar. render.dispatch no está.
create policy agent_job_insert on public.job
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'queued'
    and type in ('cad.import', 'scene.generate', 'scene.preview', 'asset.normalize')
  );

create policy agent_action_log_insert on public.agent_action_log
  for insert to agent_role
  with check (org_id = private.agent_org_id());
