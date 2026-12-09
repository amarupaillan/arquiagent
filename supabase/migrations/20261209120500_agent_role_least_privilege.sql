-- W17 · Mínimo privilegio de agent_role (corrige la lectura de tabla completa de 20261209120300).
-- Un archivo nuevo: no edita la migración de W09. Solo quita lectura y deja columnas que
-- arquiagent-mcp usa. Las políticas RLS de la migración anterior siguen vigentes.
--
-- Decisiones de frontera (conservadoras, ver services/arquiagent-mcp/README.md):
--   project: sin client_name ni address (datos de cliente; el agente no los ve).
--   proposal: sin cost_usd (costo interno).
--   job: sin payload, result ni error (datos de ejecución de workers).
--   cost_ledger: sin provider ni ref.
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

revoke select on public.intent from agent_role;
grant select (id, project_id) on public.intent to agent_role;

revoke select on public.job from agent_role;
grant select (id, org_id, project_id, type, status, idem_key, created_at) on public.job to agent_role;

revoke select on public.cost_ledger from agent_role;
grant select (id, org_id, project_id, source, usd, at) on public.cost_ledger to agent_role;
