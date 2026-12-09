# apps/web

App Next.js (TypeScript, App Router): acceso, proyectos y panel de administración de ArquiAgent.
Interfaz en español (Chile), componentes estilo shadcn/ui (copiados a mano, ver `components/ui/`).
Lienzo del iPad (W12), visor 3D y API de interpretación llegan en paquetes posteriores.

## Rutas (W11)

| Ruta | Quién | Qué hace |
|---|---|---|
| `/ingresar` | Público | Correo y contraseña |
| `/recuperar` | Público | Envía el enlace de recuperación (misma respuesta exista o no la cuenta) |
| `/restablecer` | Con enlace | Nueva contraseña (mínimo 12) |
| `/auth/callback` | Enlaces de correo | Abre la sesión (PKCE o `token_hash`) |
| `/proyectos` | Miembros | Lista de proyectos |
| `/proyectos/nuevo` | Operador, admin | Crea proyecto en blanco, con imagen o con PDF de fondo |
| `/proyectos/[id]/fondo` | Operador, admin | Sube el fondo a Storage (`sources`), tras autorizar en servidor |
| `/proyectos/[id]/calibrar` | Operador, admin | Calibra la escala con dos puntos y la distancia real en mm (el servidor recalcula) |
| `/admin/proyectos` | Admin | Todos los proyectos de la organización |
| `/admin/usuarios` | Admin | Invita usuarios (correo) y cambia roles |

Subir fondo y calibrar exigen lo mismo que actualizar el proyecto (RLS `project_update_operator`). El arquitecto puede subir a `sources` por W09, pero no actualizar `project`: queda como decisión pendiente en el PR.

`proxy.ts` refresca la sesión y redirige a `/ingresar` cualquier ruta no pública.

## Estructura

- `lib/supabase/`: clientes (navegador, servidor con cookies, admin con service_role solo en servidor).
- `lib/projects/`: lógica pura (calibración, rutas de Storage, esquemas de `project.settings`).
- `lib/auth/session.ts`: usuario y membresía; `requireRole` protege las páginas.
- `lib/database.types.ts`: tipos generados por W09 (no editar). `lib/supabase/database.ts` los envuelve.
- `e2e/`: pruebas Playwright contra la base local de Supabase CLI (ver abajo).

## Cómo se verifica

```sh
pnpm --filter @arquiagent/web lint
pnpm --filter @arquiagent/web typecheck
pnpm --filter @arquiagent/web test        # pruebas unitarias (tests/)
pnpm --filter @arquiagent/web build
```

E2E (necesita Docker y `supabase start` en la raíz del repo):

```sh
supabase start
supabase status -o env   # copiar API_URL, ANON_KEY y SERVICE_ROLE_KEY a .env.local (ver .env.example)
pnpm --filter @arquiagent/web build
pnpm --filter @arquiagent/web test:e2e
```

Las pruebas E2E se negan a correr contra cualquier URL que no sea local. Las contraseñas de prueba se
generan en cada corrida (`e2e/global-setup.ts`) y no quedan en el repo.
