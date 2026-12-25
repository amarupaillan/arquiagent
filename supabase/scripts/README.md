# scripts/

- `local-db.ts`: arranca PostgreSQL 17 embebido, aplica el stub de Supabase, las migraciones y la semilla. Lo usan las pruebas y el generador. Nunca apunta a un proyecto remoto.
- `gen-types.ts`: genera `apps/web/lib/database.types.ts` desde el catálogo de la base migrada. Se ejecuta con `pnpm --filter @arquiagent/supabase gen:types`. Las pruebas comparan el archivo con el generado.
- `build-package.ts`: junta las migraciones pendientes en los archivos de `../paquete/`, para pegarlos en el SQL Editor de Supabase. `PACKAGES` dice qué trae cada uno y en qué orden van. Una migración nueva va en un paquete nuevo, al final; uno ya entregado no cambia. `STAGES` junta lo pendiente de una entrega en un solo archivo que se puede pegar dos veces.
- `check-package.ts`: ensaya esos paquetes en local (aplicar, repetir, interrumpir, deshacer y, con `--cli`, comparar con el CLI de Supabase).
