-- W11 · D34: borrar proyectos es de admin y operator, cada uno solo en su organización.
--
-- W09 dejó el borrado solo al admin (project_delete_admin). Esta migración agrega una política
-- permisiva para el operador; las políticas permisivas se combinan con OR, así que la del admin
-- no cambia. El GRANT DELETE a authenticated ya existe desde W09.
--
-- Un proyecto con revisiones no se borra, sea quien sea: las revisiones son inmutables y
-- revision_forbid_delete rechaza el borrado en cascada (42501).
--
-- Sin ALTER ROLE ni ALTER TABLE sobre storage.* (SQLSTATE 42501 en Supabase, docs/LEARNINGS.md).

create policy project_delete_operator on public.project
  for delete to authenticated
  using (private.has_role(org_id, array['operator']));
