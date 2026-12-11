# migrations/

Migraciones de Postgres en orden de nombre. Se aplican en este orden y no se editan una vez publicadas.

1. `20261209120000_schema.sql`: roles base, tipos enum, todas las tablas de DATA_MODEL con sus índices y `check`.
2. `20261209120100_triggers.sql`: inmutabilidad de revisiones, aprobación, obsolescencia, licencia, coherencia de organización y guarda de membresía propia.
3. `20261209120200_rls.sql`: helpers de autorización, grants explícitos por columna, políticas RLS y vistas de costos.
4. `20261209120300_agent_role.sql`: permisos y políticas de `agent_role` (arquiagent-mcp).
5. `20261209120400_storage.sql`: buckets privados y políticas de `storage.objects`.
6. `20261211130000_agent_role_least_privilege.sql` (W17): lectura mínima de `agent_role` por columnas (D36).
7. `20261211130100_proposal_idem_key.sql` (W17): clave de idempotencia de propuestas, única por organización (D38).
8. `20261211130200_agent_token.sql` (W17): tokens de agente con hash, vencimiento y revocación (D37).

Una migración nueva va con marca de tiempo posterior y su prueba en `../tests/`. Ver `../README.md`.
