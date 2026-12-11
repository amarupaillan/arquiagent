-- W17 · Mínimo privilegio de agent_role (corrige la lectura de tabla completa de 20261209120300).
-- Un archivo nuevo: no edita la migración de W09. Solo quita lectura (y la escritura de precio) y
-- deja las columnas que arquiagent-mcp usa. Las políticas RLS de la migración anterior siguen.
--
-- D36 (privacidad): el agente lee el documento de revisión y campos técnicos del proyecto, solo de
-- su organización. Nunca datos del cliente ni costos internos.
--   project: sin client_name ni address (datos del cliente) ni created_by.
--   proposal: sin cost_usd (costo interno) ni decided_by.
--   catalog_item: sin price (precio de proveedor) ni confirmed_by. Tampoco puede escribir price.
--   job: sin payload, result ni error (datos de ejecución de workers).
--   cost_ledger: sin provider ni ref; cost.summary solo suma usd por fuente.
--   intent: solo id y project_id (lo que usa proposal.create para validar la referencia).
--   org, stroke, source_allowlist, agent_task, agent_action_log, render_batch, render_job: sin lectura.

revoke select on public.org, public.stroke, public.source_allowlist, public.agent_task,
  public.agent_action_log, public.render_batch, public.render_job from agent_role;

revoke select on public.project from agent_role;
grant select (id, org_id, name, phase, settings, created_at) on public.project to agent_role;

revoke select on public.proposal from agent_role;
grant select (id, org_id, project_id, revision_id, intent_id, source, ops, question, reading,
  confidence, status, final_ops, resulting_revision_id, model, latency_ms, decided_at, created_at)
  on public.proposal to agent_role;

revoke select on public.catalog_item from agent_role;
grant select (id, org_id, category, brand, model, sku, dims_mm, requirements, datasheet_asset_id,
  model_asset_id, source_url, status, created_at)
  on public.catalog_item to agent_role;
revoke insert (price) on public.catalog_item from agent_role;

revoke select on public.intent from agent_role;
grant select (id, project_id) on public.intent to agent_role;

revoke select on public.job from agent_role;
grant select (id, org_id, project_id, type, status, idem_key, created_at) on public.job to agent_role;

revoke select on public.cost_ledger from agent_role;
grant select (id, org_id, project_id, source, usd, at) on public.cost_ledger to agent_role;
