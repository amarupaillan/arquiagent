# Versiones fijadas

Anotar aquí la versión o el commit exacto de cada dependencia externa.

| Dependencia | Versión / commit | Fecha |
|---|---|---|
| CADCraft | por fijar (W06) | |
| Sculta | por fijar (W04) | |
| Blender | por fijar (W05) | |
| Raven | por fijar (SETUP paso 3) | |
| firecrawl-mcp | 3.x | 2026-12-10 |

## Herramientas y dependencias directas (W01)

Fecha de consulta: 2026-12-09 (reloj local). Las versiones se consultaron en el registro real (`npm view`, PyPI, `gh api`). Ojo: algunas fechas de publicación del registro son posteriores a esa fecha; por eso `@types/node` se fijó en 22.20.7 y no en 22.20.8.

| Herramienta / dependencia | Versión exacta | Fecha de consulta | Dónde se fija |
|---|---|---|---|
| Node.js | 22.24.0 | 2026-12-09 | `.nvmrc`, `package.json` engines `>=22 <23` |
| pnpm | 12.29.0 | 2026-12-09 | `packageManager` (raíz) |
| uv | 0.13.14 | 2026-12-09 | CI (`astral-sh/setup-uv`) y entorno local |
| Python | 3.12.13 | 2026-12-09 | `.python-version` (`uv python install 3.12`) |
| TypeScript | 6.0.3 | 2026-12-09 | Limitado a `<6.1.0` por `typescript-eslint@8.75.0` y `eslint-config-next@16.5.1` (TS 7.0.2 queda fuera) |
| Next.js | 16.5.1 | 2026-12-09 | `apps/web` |
| React | 19.3.1 | 2026-12-09 | `apps/web` |
| react-dom | 19.3.1 | 2026-12-09 | `apps/web` |
| @types/react | 19.3.3 | 2026-12-09 | `apps/web` |
| @types/react-dom | 19.3.0 | 2026-12-09 | `apps/web` |
| @types/node | 22.20.7 | 2026-12-09 | Raíz y paquetes (línea 22, igual que Node del proyecto) |
| Turborepo | 2.11.14 | 2026-12-09 | Raíz |
| Vitest | 5.1.2 | 2026-12-09 | Paquetes TS y `apps/web` (`vitest@5` exige Node `^22.12.0`) |
| ESLint | 9.39.5 | 2026-12-09 | Raíz y paquetes. Ver nota de deprecación abajo |
| @eslint/js | 9.39.5 | 2026-12-09 | Raíz |
| typescript-eslint | 8.75.0 | 2026-12-09 | Raíz |
| eslint-config-next | 16.5.1 | 2026-12-09 | `apps/web` |
| eslint-config-prettier | 10.2.0 | 2026-12-09 | Raíz |
| Prettier | 3.10.2 | 2026-12-09 | Raíz |
| Ruff | 0.17.7 | 2026-12-09 | Grupo `dev` (raíz) |
| mypy | 2.4.1 | 2026-12-09 | Grupo `dev` (raíz) |
| pytest | 9.2.0 | 2026-12-09 | Grupo `dev` (raíz) |
| hatchling | 1.33.0 | 2026-12-09 | Build backend de los miembros Python |
| actions/checkout | v7.0.1 · `3d3c42e5aac5ba805825da76410c181273ba90b1` | 2026-12-09 | `.github/workflows/ci.yml` |
| actions/setup-node | v7.2.0 · `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | 2026-12-09 | `.github/workflows/ci.yml` |
| pnpm/action-setup | v6.1.1 · `73e46992e05b19abd31f2f3c20e0e7370d762115` | 2026-12-09 | `.github/workflows/ci.yml` |
| astral-sh/setup-uv | v10.4.2 · `36300bab3f61b84e19f32b6bd26b7897f3c7e951` | 2026-12-09 | `.github/workflows/ci.yml` |

Notas:
- ESLint 9.39.5 aparece como deprecado en pnpm 12. Se mantiene porque `eslint-config-next@16.5.1` y sus plugins (`eslint-plugin-react`, `eslint-plugin-import`, `eslint-plugin-jsx-a11y`) no aceptan ESLint 10. Revisar al actualizar Next.
- `actions/setup-python` no se usa: `uv` descarga Python 3.12 según `.python-version`.

## Base de datos y pruebas de permisos (W09)

Fecha de consulta: 2026-12-09. Sin Supabase CLI: el esquema se prueba con PostgreSQL embebido (sin Docker).

| Dependencia | Versión exacta | Fecha de consulta | Dónde se fija |
|---|---|---|---|
| embedded-postgres | 17.12.0-beta.19 | 2026-12-09 | `supabase/package.json` (pruebas y generación de tipos; binario PostgreSQL 17.12 por plataforma) |
| pg (node-postgres) | 8.23.1 | 2026-12-09 | `supabase/package.json` |
| @types/pg | 8.23.1 | 2026-12-09 | `supabase/package.json` |

Notas:
- Versión de PostgreSQL usada en pruebas: 17.12 (la misma línea mayor que Supabase). Verificada con `server_version` al arrancar.
- pnpm 12 no ejecuta scripts de build por defecto. `pnpm-workspace.yaml` permite solo `@embedded-postgres/darwin-arm64` y `@embedded-postgres/linux-x64` (`allowBuilds`), porque su postinstall enlaza las librerías del binario.
- Supabase CLI: no usada en W09. Si se adopta más adelante, fijar su versión aquí y en CI.

## W11 — Esqueleto web y proyectos (`apps/web`)

Fecha de consulta: 2026-12-09. Versiones exactas en `apps/web/package.json` (`--save-exact`).

| Dependencia | Versión exacta | Uso |
|---|---|---|
| @supabase/supabase-js | 2.120.0 | Cliente de Auth, base y Storage |
| @supabase/ssr | 0.12.7 | Sesión en cookies (servidor, navegador y proxy) |
| zod | 4.6.7 | Validación de formularios y de `project.settings` |
| server-only | 0.0.1 | Impide importar clientes con service_role en el navegador |
| radix-ui | 1.8.4 | Primitivas (Slot, Label) de los componentes estilo shadcn/ui |
| class-variance-authority | 0.7.1 | Variantes de botón |
| clsx | 2.1.1 | Utilidad `cn` |
| tailwind-merge | 3.7.3 | Utilidad `cn` |
| pdfjs-dist | 6.5.438 | Render de la primera página de un PDF de fondo en el navegador |
| tailwindcss | 4.3.5 | Estilos (dev) |
| @tailwindcss/postcss | 4.3.5 | Plugin de PostCSS (dev) |
| @playwright/test | 1.66.0 | Pruebas E2E (dev). Ver nota de `minimumReleaseAgeExclude` |

CI (`.github/workflows/ci.yml`, job `e2e`):

| Herramienta | Versión / commit | Dónde |
|---|---|---|
| supabase/setup-cli | v3.2.0 · `689adcfb80d947100a1eab127289b97d1fb07b13` | Instala la CLI |
| Supabase CLI | 3.6.0 | Parámetro `version` de setup-cli. Levanta la base local (Docker del runner) |
| actions/upload-artifact | v7.0.2 · `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | Reporte de Playwright si falla |

Notas:
- `pnpm-workspace.yaml` tiene `minimumReleaseAgeExclude` para `@playwright/test`, `playwright` y `playwright-core` 1.66.0. pnpm lo agregó porque la versión es muy reciente. **Decisión pendiente del dueño**: aceptar la excepción o esperar a una versión más antigua.
- Supabase local no corre en este equipo (sin Docker). Las pruebas E2E se verifican en CI.
