# Versiones fijadas

Anotar aquí la versión o el commit exacto de cada dependencia externa.

| Dependencia | Versión / commit | Fecha |
|---|---|---|
| CADCraft | v0.21.0 · commit `8c0f7658a3cadea9c9b303bd1cc80b5108328bc6` · `cadcraft-cli` macOS universal, sha256 `d429ec597ecf5f0968c2fcf99b9b8775419aed33ef5f6574cfc362a6c7b1de2a` (zip `18419d96…b202`, verificado con `SHA256SUMS.txt` firmado) | 2026-12-09 (W06) |
| Sculta | por fijar (W04) | |
| Blender | por fijar (W05) | |
| Raven | por fijar (SETUP paso 3) | |
| firecrawl-mcp | 3.x | 2026-12-10 |
| ezdxf | 1.4.5 | 2026-12-09 (W06, spike S1) |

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
| ezdxf | 1.4.5 | 2026-12-09 | `spikes/s1-cadcraft/pyproject.toml` (proyecto uv propio, fuera del workspace de la raíz) |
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
| @playwright/test | 1.65.2 (publicado 2026-12-01) | Pruebas E2E (dev). Misma versión en `apps/web/package.json` y `pnpm-lock.yaml` |

CI (`.github/workflows/ci.yml`, job `e2e`):

| Herramienta | Versión / commit | Dónde |
|---|---|---|
| supabase/setup-cli | v3.2.0 · `689adcfb80d947100a1eab127289b97d1fb07b13` | Instala la CLI |
| Supabase CLI | 3.6.0 | Parámetro `version` de setup-cli. Levanta la base local (Docker del runner) |
| actions/upload-artifact | v7.0.2 · `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | Reporte de Playwright si falla |

Notas:
- Playwright 1.66.0 (publicado 2026-12-10) queda dentro de la ventana de antigüedad mínima de pnpm de `main`; se fijó 1.65.2 en vez de pedir excepción. `pnpm-workspace.yaml` no tiene excepciones de Playwright.
- Supabase local no corre en este equipo (sin Docker). Las pruebas E2E solo se verifican en CI.
- uv (`pyproject.toml` raíz): `exclude-newer = "7 days"` con excepciones `ruff` y `datamodel-code-generator`, que son versiones fijadas de dev publicadas dentro de la ventana.
## W10 (ops-schema y plan-core)

Fecha de consulta: 2026-12-09. Versiones exactas: sin `^` ni `~`. Verificadas con `npm view` y el índice de PyPI.

| Dependencia | Versión exacta | Dónde se fija | Nota |
|---|---|---|---|
| zod | 4.6.7 | `packages/ops-schema` (dependencies) | Último 4.x estable (dist-tag `latest`). Incluye `z.toJSONSchema`. |
| fast-check | 4.11.0 | `packages/plan-core` (devDependencies) | Propiedades aleatorias con semilla fija. |
| datamodel-code-generator | 0.111.0 | Raíz, grupo `dev` de uv | Genera `packages/ops-schema/python/arquiagent_ops/models.py`. |
| pydantic | 2.14.4 | `packages/ops-schema/python` (dependencies) | Modelos Pydantic v2. |
| hatchling | 1.33.0 | `packages/ops-schema/python` (build-system) | Sin cambio respecto a W01. |
| typescript, vitest, @types/node, eslint | sin cambio | Paquetes TS | Versiones de W01. |

## W13 (ai-adapter, interpretar y voz)

Fecha de consulta: 2026-12-09. Versiones exactas: sin `^` ni `~`.

| Dependencia | Versión exacta | Dónde se fija | Nota |
|---|---|---|---|
| @anthropic-ai/sdk | 1.18.0 (publicada 2026-12-07) | `packages/ai-adapter` (dependencies) | Único import de SDK de proveedor del repo. Se descartó 1.19.0 (publicada 2026-12-09 18:57 UTC) y 1.20.0 (2026-12-10) por la política de antigüedad mínima de pnpm; no se agregó ninguna excepción. |
| zod | 4.6.7 | `apps/web` (dependencies) | Misma versión que W10; ahora también la usa la web para validar las peticiones. |
| Deepgram (API REST `api.deepgram.com/v1/listen`) | modelo `nova-3` | `packages/ai-adapter/src/voice/deepgram.ts` | Sin SDK: llamada HTTP directa. Modelo por verificar con soporte de español. |

Precios de modelo (USD por millón de tokens), verificados el 2026-12-09 en https://platform.claude.com/docs/en/about-claude/pricing:

| Modelo | Entrada | Salida |
|---|---|---|
| claude-haiku-5-5 | 0,10 (prompts hasta 100.000 tokens) | 0,50 |
| claude-sonnet-5-5 | 2,00 | 10,00 |
| claude-opus-5-5 | 4,00 | 20,00 |

### Cambios transitivos de `uv.lock` por `exclude-newer` (W11)

Respecto de `main` (2b8fa54), el enfriamiento de 7 días baja cuatro paquetes transitivos de desarrollo. Ningún paquete se añade ni se elimina.

| Paquete | En `main` | En W11 | Motivo |
|---|---|---|---|
| argcomplete | 3.9.1 | 3.8.0 | Publicado dentro de la ventana de 7 días |
| black | 26.12.0 | 26.10.1 | Ídem |
| platformdirs | 4.14.10 | 4.14.9 | Ídem |
| typeguard | 4.7.0 | 4.6.1 | Ídem |

Excepciones puntuales en `pyproject.toml` raíz (`exclude-newer-package`): `ruff` 0.17.7 y `datamodel-code-generator` 0.111.0, versiones fijadas de dev. Ambas se mantienen.

Pendiente: `docs/SECURITY.md` §8 dice que la antigüedad mínima de paquetes "queda pendiente", mientras que el enfriamiento de uv sí está activo. Contradicción textual sin resolver; no se edita SECURITY.md sin autorización del dueño.
