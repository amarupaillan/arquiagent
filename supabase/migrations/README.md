# migrations/

Migraciones de Postgres en orden de nombre. Se aplican en este orden y no se editan una vez publicadas.

1. `20261209120000_schema.sql`: roles base, tipos enum, todas las tablas de DATA_MODEL con sus índices y `check`.
2. `20261209120100_triggers.sql`: inmutabilidad de revisiones, aprobación, obsolescencia, licencia, coherencia de organización y guarda de membresía propia.
3. `20261209120200_rls.sql`: helpers de autorización, grants explícitos por columna, políticas RLS y vistas de costos.
4. `20261209120300_agent_role.sql`: permisos y políticas de `agent_role` (arquiagent-mcp).
5. `20261209120400_storage.sql`: buckets privados y políticas de `storage.objects`.
6. `20261211120000_architect_settings_storage_limits.sql` (W11): el arquitecto actualiza solo `project.settings` (D34) y el bucket `sources` acepta hasta 50 MB y solo PDF, PNG, JPEG, WEBP, DXF y DWG (D35).
7. `20261211121000_operator_project_delete.sql` (W11): el operador también borra proyectos de su organización (D34), además del admin.
8. `20261211220000_sketch_flow.sql` (D51): el arquitecto crea sus planos, la lectura del croquis se guarda como propuesta con la sesión de la persona y `learned_note` guarda lo que le enseña a la IA.
9. `20261211233127_architect_plain_projects.sql` (D51): los planos que crea el arquitecto nacen sin cliente, dirección ni fase.
10. `20261222110000_library.sql`: librería de productos (nombre, familia, foto, medidas con su fuente), sitios que el arquitecto permite y búsquedas guardadas. No aplicada. No depende de las de Levanta (`20261222100000` a `20261222100200`, en la rama `db-levanta-compartida`).

Una migración nueva va con marca de tiempo posterior y su prueba en `../tests/`. Ver `../README.md`.
