# scripts/

- `local-db.ts`: arranca PostgreSQL 17 embebido, aplica el stub de Supabase, las migraciones y la semilla. Lo usan las pruebas y el generador. Nunca apunta a un proyecto remoto.
- `gen-types.ts`: genera `apps/web/lib/database.types.ts` desde el catálogo de la base migrada. Se ejecuta con `pnpm --filter @arquiagent/supabase gen:types`. Las pruebas comparan el archivo con el generado.
- `build-package.ts`: junta las migraciones pendientes en `../paquete/aplicar.sql`, para pegarlas en el SQL Editor de Supabase. `LAST_APPLIED` es la última aplicada en el proyecto alojado: se actualiza después de aplicar.
- `check-package.ts`: ensaya ese paquete en local (aplicar, repetir, interrumpir, deshacer y, con `--cli`, comparar con el CLI de Supabase).
