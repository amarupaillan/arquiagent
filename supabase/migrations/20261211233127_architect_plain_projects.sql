-- D51 · Afina project_insert_architect (20261211220000_sketch_flow.sql, ya publicada).
--
-- El arquitecto crea planos solo con nombre. Cliente, dirección y fase siguen siendo de operator y
-- admin (D34), igual que al editarlos (project_guard_architect_update).
alter policy project_insert_architect on public.project
  with check (
    private.has_role(org_id, array['architect'])
    and created_by = (select auth.uid())
    and client_name is null
    and address is null
    and phase = 'plano'
  );
