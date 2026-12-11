# migrations/

Migraciones de Postgres en orden de nombre. Se aplican en este orden y no se editan una vez publicadas.

1. `20261209120000_schema.sql`: roles base, tipos enum, todas las tablas de DATA_MODEL con sus índices y `check`.
2. `20261209120100_triggers.sql`: inmutabilidad de revisiones, aprobación, obsolescencia, licencia, coherencia de organización y guarda de membresía propia.
3. `20261209120200_rls.sql`: helpers de autorización, grants explícitos por columna, políticas RLS y vistas de costos.
4. `20261209120300_agent_role.sql`: permisos y políticas de `agent_role` (arquiagent-mcp).
5. `20261209120400_storage.sql`: buckets privados y políticas de `storage.objects`.

Una migración nueva va con marca de tiempo posterior y su prueba en `../tests/`. Ver `../README.md`.
