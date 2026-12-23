# tests/

Pruebas Vitest contra un PostgreSQL embebido (`global-setup.ts`). Cada prueba corre en una transacción que se revierte.

- `helpers.ts`: cambio de identidad (`assume`), intentos con savepoint (`attempt`) y códigos de error.
- `fixtures.ts`: mundo de prueba con dos organizaciones y un usuario por rol.
- `rls-roles.test.ts`: matriz de viewer, architect, operator y admin, y auto-promoción.
- `rls-isolation.test.ts`: anon y otras organizaciones.
- `integrity.test.ts`: inmutabilidad, aprobación, obsolescencia, licencia y restricciones.
- `agent-role.test.ts`: lo que `agent_role` puede y no puede hacer.
- `storage.test.ts`: buckets y políticas por ruta y rol.
- `schema.test.ts`: RLS activo, grants, funciones endurecidas, semilla y configuración de Auth.
- `levanta-scan.test.ts`: escaneos de Levanta v2: permisos por tabla y función, un solo trabajo con dos conexiones a la vez, topes y borrado de la pieza.
- `package.test.ts`: `paquete/` al día, y qué migraciones trae cada archivo.
- `types.test.ts`: `apps/web/lib/database.types.ts` sincronizado con el esquema.
- `fixtures/supabase-stub.sql`: simulación de `auth`, `storage` y roles. Solo para pruebas.
