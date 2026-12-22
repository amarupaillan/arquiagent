# scripts/

- `local-db.ts`: arranca PostgreSQL 17 embebido, aplica el stub de Supabase, las migraciones y la semilla. Lo usan las pruebas y el generador. Nunca apunta a un proyecto remoto.
- `gen-types.ts`: genera `apps/web/lib/database.types.ts` desde el catálogo de la base migrada. Se ejecuta con `pnpm --filter @arquiagent/supabase gen:types`. Las pruebas comparan el archivo con el generado.
- `check-pending-migrations.ts`: ensaya en local las migraciones de Levanta y la de la librería (órdenes, datos, deshacer y, con `--cli`, el CLI de Supabase). Análisis en `docs/pendientes/migraciones-2026-12-22.md`.
- `rollback/`: SQL para deshacer esas migraciones a mano. No son migraciones y `db push` no las lee.
