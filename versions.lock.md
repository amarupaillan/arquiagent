# Versiones fijadas

Anotar aquí la versión o el commit exacto de cada dependencia externa.

| Dependencia | Versión / commit | Fecha |
|---|---|---|
| CADCraft | v0.21.0 · commit `8c0f7658a3cadea9c9b303bd1cc80b5108328bc6` · `cadcraft-cli` macOS universal, sha256 `d429ec597ecf5f0968c2fcf99b9b8775419aed33ef5f6574cfc362a6c7b1de2a` (zip `18419d96…b202`, verificado con `SHA256SUMS.txt` firmado) | 2026-12-09 (W06) |
| Sculta | commit `739a894047181249f900253cc953dec98a517fd4` (crate `sculta-cli` 0.4.6, GPL-3.0-or-later) | 2026-12-09 |
| Blender | por fijar (W05). No instalado en S4; candidato Blender 5.3.1 (cask Homebrew, consultado 2026-12-09) | |
| Raven | e0cdc9efc3f01047dde588e6e96a38b24bd28787 (commit de `main`; la CLI informa 0.2.9; el tag `v0.2.9` es `40e6276f587dbfc399724e481a32998c5287c450`, no usado) | 2026-12-09 (commit fechado 2026-12-10 16:52 UTC) |
| firecrawl-mcp | 3.x | 2026-12-10 |
| ezdxf | 1.4.5 | 2026-12-09 (W06, spike S1; W15 `services/cad-worker`) |
| psycopg (binary) | 3.3.10 | 2026-12-10 (W15) |
| matplotlib | 3.11.2 | 2026-12-11 (D29, `services/cad-worker`: PDF a escala) |
| @supabase/supabase-js | 2.120.0 | 2026-12-10 (W15, `apps/web`) |
| imagen postgres (CI, pruebas) | 17.12-bookworm | 2026-12-10 (W15) |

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

## Dependencias del spike S2 (W02)

Fecha de consulta: 2026-12-09. El spike usa las mismas versiones de Next, React, TypeScript, Vitest y ESLint que `apps/web`. Solo agrega esta:

| Dependencia | Versión exacta | Fecha de consulta | Dónde se fija |
|---|---|---|---|
| perfect-freehand | 1.2.3 | 2026-12-09 | `spikes/s2-ink/package.json` (licencia MIT) |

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
| dwgpdf | 1.0.5 | DWF → PDF en el navegador (WebAssembly, MIT). Con parche `patches/dwgpdf@1.0.5.patch`: el paquete dice no tener efectos laterales y Next se saltaba su inicio |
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
- Playwright 1.66.0 (publicado 2026-12-10) quedaba dentro del `minimumReleaseAge` por defecto de pnpm 12 (1 día) cuando se fijó la versión; se fijó 1.65.2 en vez de pedir excepción. `pnpm-workspace.yaml` no tiene excepciones de Playwright. Los 7 días en pnpm quedan diferidos hasta el 2026-12-28 (D41).
- Supabase local no corre en este equipo (sin Docker). Las pruebas E2E solo se verifican en CI.
- uv (`pyproject.toml` raíz, D41): `exclude-newer = "7 days"` con excepciones fijadas `datamodel-code-generator` 0.111.0, `psycopg` 3.3.10, `psycopg-binary` 3.3.10 y `ruff` 0.17.7, publicadas dentro de la ventana; se revisan el 2026-12-28. Sin la excepción de `psycopg` (publicado 2026-12-08, lo usa `cad-worker`), `uv lock --upgrade` no resuelve. El bloque `[tool.uv]` va al inicio del archivo, igual que en W31 y W17, para que al mezclar dos PR no queden dos tablas `[tool.uv]` (ver `docs/LEARNINGS.md`).

### Cambios transitivos de `uv.lock` por `exclude-newer` (W11)

Respecto de `main` (0d2766f), el enfriamiento de 7 días baja cuatro paquetes transitivos de desarrollo. Ningún paquete se añade ni se elimina.

| Paquete | En `main` | En W11 | Motivo |
|---|---|---|---|
| argcomplete | 3.9.1 | 3.8.0 | Publicado dentro de la ventana de 7 días |
| black | 26.12.0 | 26.10.1 | Ídem |
| platformdirs | 4.14.10 | 4.14.9 | Ídem |
| typeguard | 4.7.0 | 4.6.1 | Ídem |

## Spike S6 (W08): Raven y dependencias del spike

Fecha de consulta: 2026-12-09 (reloj local). Commit de Raven tomado de `EverMind-AI/Raven` rama por defecto (`gh repo clone`), revisado en código; la fecha de commit que informa git es 2026-12-10 16:52 UTC.

| Herramienta / dependencia | Versión exacta | Fecha de consulta | Dónde se fija |
|---|---|---|---|
| Raven (commit) | e0cdc9efc3f01047dde588e6e96a38b24bd28787 · CLI `raven` 0.2.9 (tag `v0.2.9` = 40e6276, distinto; no usado) | 2026-12-09 | `spikes/s6-raven/pyproject.toml` (`raven @ git+...@<sha>`) |
| mcp (SDK Python, MCPServer) | 2.3.0 | 2026-12-09 | `spikes/s6-raven/pyproject.toml` (Raven exige `>=2.3.0,<3`) |
| aiohttp (cliente WebSocket) | 3.14.5 | 2026-12-09 | `spikes/s6-raven/pyproject.toml` (Raven exige `>=3.13.4`) |
| pytest | 9.2.0 | 2026-12-09 | `spikes/s6-raven/pyproject.toml` (grupo `dev`, igual al raíz) |

Nota sobre la fecha de consulta del pin de Raven (revisión final, 2026-12-09 16:21 -03): `date` del equipo marca 2026-12-09 19:21 UTC; la cabecera `Date` de `api.github.com` marca 2026-12-11 04:26 GMT. El commit `e0cdc9e` figura como fechado 2026-12-10 16:52 UTC. Con el reloj local atrasado, las fechas de consulta de este archivo serían anteriores al commit, que es lo observado. Hipótesis sin confirmar: el reloj local está atrasado; no se verificó con otra fuente. La fecha de consulta no se cambió.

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

## Cola y cad-worker (W15)

Fecha de consulta: 2026-12-10. Versiones exactas consultadas en PyPI y npm.

| Dependencia | Versión exacta | Dónde se fija | Nota |
|---|---|---|---|
| ezdxf | 1.4.5 | `services/cad-worker/pyproject.toml` | Exportación DXF y validación independiente. Mismo número que el spike S1 |
| psycopg[binary] | 3.3.10 | `services/cad-worker/pyproject.toml` | Cola sobre Postgres (`SKIP LOCKED`). Binario incluido, sin libpq del sistema |
| @supabase/supabase-js | 2.120.0 | `apps/web/package.json` | Ruta "Exportar" con el JWT del operador (RLS). Sin clave de servicio en la web |
| postgres (imagen CI) | 17.12-bookworm | `.github/workflows/ci.yml`, job Python | Solo pruebas, `trust`, sin datos. Misma línea mayor que Supabase |
| CADCraft (solo import DWG) | v0.21.0 · sha256 `d429ec59…1de2a` | `services/cad-worker/src/cad_worker/cadcraft.py` | Binario fuera del repo; se verifica el sha256 antes de ejecutarlo. No se usa para exportar |

Notas:
- Pruebas de base de datos Python: requieren `ARQUIAGENT_TEST_DATABASE_URL` (PostgreSQL 17 con permiso `CREATE DATABASE`). Sin la variable se omiten con motivo explícito.

## W13 (ai-adapter, interpretar y voz)

Fecha de consulta: 2026-12-09. Versiones exactas: sin `^` ni `~`.

| Dependencia | Versión exacta | Dónde se fija | Nota |
|---|---|---|---|
| @anthropic-ai/sdk | 1.18.0 (publicada 2026-12-07) | `packages/ai-adapter` (dependencies) | Único import de SDK de proveedor del repo. Se descartó 1.19.0 (publicada 2026-12-09 18:57 UTC) y 1.20.0 (2026-12-10) por la política de antigüedad mínima de pnpm; no se agregó ninguna excepción. |
| zod | 4.6.7 | `apps/web` (dependencies) | Misma versión que W10; ahora también la usa la web para validar las peticiones. |
| Deepgram (API REST `api.deepgram.com/v1/listen`) | modelo `nova-3` | `packages/ai-adapter/src/voice/deepgram.ts` | Sin SDK: llamada HTTP directa. Modelo por verificar con soporte de español. |

Precios de modelo (USD por millón de tokens), verificados el 2026-12-09 (los 5.6, el 2026-12-22) en https://platform.claude.com/docs/en/about-claude/pricing:

| Modelo | Entrada | Salida |
|---|---|---|
| claude-haiku-5-5 | 0,10 (prompts hasta 100.000 tokens) | 0,50 |
| claude-sonnet-5-5 | 2,00 | 10,00 |
| claude-opus-5-5 | 4,00 | 20,00 |
| claude-opus-5-6 | 4,00 | 20,00 |
| claude-sonnet-5-6 | 2,00 | 10,00 |

## Maqueta y render en la app

Fecha de consulta: 2026-12-22. Fijadas en `packages/scene-view/package.json`, `apps/web/package.json` y `pnpm-lock.yaml`.

| Dependencia | Versión exacta | Licencia | Para qué |
|---|---|---|---|
| three | 0.188.0 | MIT | Maqueta y render |
| three-mesh-bvh | 0.10.1 | MIT | La pide `three-gpu-pathtracer` |
| three-gpu-pathtracer | 0.0.31 | MIT | La foto. Está antes de la 1.0: puede cambiar entre versiones |
| oidn-webgpu | 0.7.1 | MIT | Limpia el grano de la foto |

El render realista va aparte, en `services/render-worker/pyproject.toml` y su `uv.lock`. Fecha de consulta: 2026-12-23.

| Dependencia | Versión exacta | Licencia | Para qué |
|---|---|---|---|
| bpy (Blender) | 5.3.1 | GPL-3.0 | Calcula la foto. Corre como proceso aparte |
| modal | 1.7.0 | Apache-2.0 | Publicar en Modal |
| fastapi | 0.168.1 | MIT | La puerta web en Modal |
| starlette | 1.10.0 | BSD-3-Clause | La usa fastapi. Fijada: la 0.50.0 tiene fallas de seguridad publicadas |
| httpx | 0.28.1 | BSD-3-Clause | Solo para probar la puerta |

El cielo, las texturas y los pesos del limpiador están en `apps/web/public/estudio/`, con fuente y licencia en `LICENCIAS.md`.

## Spike S4 (W04): Sculta y visor three.js

Fecha de consulta: 2026-12-09. Usado solo en `spikes/s4-sculta/`. Sculta se ejecuta como CLI en proceso separado (GPL-3.0); no se enlaza en nuestro código.

| Dependencia | Versión / commit exacto | Fecha de consulta | Dónde se fija |
|---|---|---|---|
| Sculta (CLI `sculta`) | commit `739a894047181249f900253cc953dec98a517fd4`, crate `sculta-cli` 0.4.6 (el tag `v0.4.6` usa el nombre anterior Forma y es un commit anterior; no se usa) | 2026-12-09 | `spikes/s4-sculta/README.md` (comando `cargo install --locked --git … --rev …`) |
| Rust / cargo | 1.100.1 (`cargo 1.100.1 (3acc79c0c 2026-11-05)`, Homebrew `rust`) | 2026-12-09 | Entorno local. Se compiló con `cargo install --locked` |
| three.js | 0.187.0 (publicado 2026-10-30) | 2026-12-09 | `spikes/s4-sculta/viewer/package.json` y `pnpm-lock.yaml` |
| pnpm (spike viewer) | 12.29.0 | 2026-12-09 | `packageManager` del repo, vía `corepack pnpm@12.29.0` |
| pytest (spike) | 9.2.0 | 2026-12-09 | `spikes/s4-sculta/pyproject.toml` y `uv.lock` (proyecto propio, no miembro del workspace raíz) |
| ruff (lint, mismo que el CI) | 0.17.7 | 2026-12-09 | `uvx ruff@0.17.7 check .` desde la raíz (el job Python del CI corre `uv run ruff check .`, que incluye `spikes/`). `spikes/s4-sculta/pyproject.toml` declara las mismas reglas con `src` propio, así el resultado no cambia según el directorio. No es dependencia del spike |

Notas:
- Blender no se instaló en S4. La versión candidata aparece arriba; la verificación queda para W05.
- `sculta-3d` (npm, WASM) no se usa.

## W31 (importación de PDF, `services/cad-worker`)

Fecha de consulta: 2026-12-11 (PyPI). Versiones exactas, sin `^` ni `~`. Licencias leídas de los metadatos instalados.

| Dependencia | Versión exacta | Dónde se fija | Licencia | Nota |
|---|---|---|---|---|
| pdfplumber | 0.11.11 | `services/cad-worker/pyproject.toml` | MIT | Líneas, rectángulos, curvas y palabras de PDF vectorial (D30). Publicada 2026-11-21 |
| pypdfium2 | 5.15.2 | `services/cad-worker/pyproject.toml` | BSD-3-Clause o Apache-2.0 (más las licencias permisivas de las bibliotecas que trae PDFium) | Rasterizar escaneos a 150 dpi (D30). Publicada 2026-11-09. Sin `py.typed`: override de mypy acotado a `pypdfium2` |
| ezdwg | 0.24.0 | `services/cad-worker/pyproject.toml` | MIT | Lee DWG y lo pasa a DXF (D59). Paquete nuevo y chico: fijado y dentro del subproceso acotado. Sin `py.typed` |
| svgelements | 1.9.6 | `services/cad-worker/pyproject.toml` | MIT | Trazos de SVG y DWFx (D59). Sin `py.typed` |
| pi-heif | 1.4.0 | `services/cad-worker/pyproject.toml` | BSD-3-Clause (trae libheif y libde265, LGPL-3.0, enlazadas dinámicamente) | Solo leer HEIC. No `pillow-heif`: su rueda trae x265, que es GPL |
| shapely | 2.2.0 | `services/cad-worker/pyproject.toml` | BSD-3-Clause | Polígonos de recintos. Publicada 2026-10-07. Sin stubs: `ignore_missing_imports` acotado a `shapely` |
| pdfminer-six | 20260107 | transitiva de pdfplumber (`uv.lock`) | MIT | Analizador de PDF que usa pdfplumber. Posterior al arreglo de CVE-2025-64512 (20251107) |
| pillow | 13.0.0 | `services/cad-worker/pyproject.toml` (y transitiva de pdfplumber) | MIT-CMU | Imágenes de pdfplumber y PNG de pypdfium2 |
| cryptography | 51.0.1 (48.0.1 en Mac con Intel) | transitiva de pdfminer-six (`uv.lock`) | Apache-2.0 o BSD-3-Clause | Descifrado de PDF cifrados. Publicada 2026-12-04. La 51 no trae rueda para Mac con Intel: ahí se fija la última que la trae (`override-dependencies` en `pyproject.toml`) |
| cffi | 2.1.1 | transitiva de cryptography (`uv.lock`) | MIT-0 | |
| pycparser | 3.12 | transitiva de cffi (`uv.lock`) | BSD-3-Clause | |
| charset-normalizer | 3.5.3 | transitiva de pdfminer-six (`uv.lock`) | MIT | Detección de codificación |

Política de enfriamiento (D41):

- Raíz `pyproject.toml`: `[tool.uv] exclude-newer = "7 days"`. Las dependencias de W31 tienen más de 7 días; no requieren exención.
- Exenciones puntuales (`exclude-newer-package`) vigentes, hasta el 2026-12-28: `datamodel-code-generator` 0.111.0, `ruff` 0.17.7, `psycopg` 3.3.10 y `psycopg-binary`.
- Efecto en el lock respecto de `main` (sin `exclude-newer` en la raíz): bajan `argcomplete` 3.9.1 → 3.8.0, `black` 26.12.0 → 26.10.1, `platformdirs` 4.14.10 → 4.14.9 y `typeguard` 4.7.0 → 4.6.1, todas transitivas de `datamodel-code-generator` (solo desarrollo) y publicadas entre el 2026-12-06 y el 2026-12-10.

## Levanta v2, parte E (de las fotos a la geometría, `services/model-worker`)

Fecha de consulta: 2026-12-22 (PyPI, GitHub y Hugging Face). `uv.lock` no suma ningún paquete de terceros.

| Dependencia | Versión exacta | Dónde se fija | Licencia | Nota |
|---|---|---|---|---|
| numpy | 2.5.5 | `services/model-worker/pyproject.toml` | BSD-3-Clause (más las licencias permisivas de lo que trae) | Ya estaba en `uv.lock`; ahora se usa directamente |
| shapely | 2.2.0 | `services/model-worker/pyproject.toml` | BSD-3-Clause | La misma de cad-worker |
| pydantic | 2.14.4 | `services/model-worker/pyproject.toml` | MIT | Ya estaba en `uv.lock` |
| psycopg | 3.3.10 | `services/model-worker/pyproject.toml` | LGPL-3.0 | La misma de cad-worker |
| pycolmap | 4.2.1 (COLMAP, commit `bd1fcf6`) | `src/model_worker/poses.py` | BSD-3-Clause; las bibliotecas que trae el paquete no se revisaron una por una | **No instalada.** Opcional, en su propia carpeta, como proceso aparte. Publicada 2026-09-29. `cp312-macosx_14_0_arm64.whl`, 20,8 MB, sha256 `1cacb57103909bb0adec666b06122add8ea8024682d83fc5903145e01297f243` |
| modal | 1.7.0 | `services/model-worker/README.md` | Apache-2.0 | **No instalada.** Solo si se enciende el respaldo. Publicada 2026-12-01 |
| MapAnything (código) | v1.1.3, commit `9d1db2dd728bd8a10e74b15d2eb646e1bf933791` | `services/model-worker/deploy/modal_dense.py` | Apache-2.0 | **No instalada.** Al armar la imagen baja de torch.hub el código de DINOv2, sin fijar |
| `facebook/map-anything-apache` (pesos) | revisión `00f9c245bbcb60522d1ed7f9e9d88462c6e3f38a` | `services/model-worker/deploy/modal_dense.py` | Apache-2.0, según su tarjeta | **No descargados.** 4,9 GB, sha256 `fa06c0fdccefc5048e072c85935d5789b1e36b307f3859033c17f9dcb9fd5201`. El modelo `facebook/map-anything`, sin `-apache`, no permite uso comercial |
| torch y torchvision | 2.15.0 y 0.29.2 | `services/model-worker/deploy/modal_dense.py` | BSD-3-Clause y otras permisivas; BSD | **No instaladas.** Solo dentro de la imagen de Modal. Publicadas 2026-10-28 |

## Levanta v2, app (`apps/levanta/package.json`)

Expo SDK 58, solo módulos que trae Expo Go. Todas con más de 7 días de publicadas al 2026-12-22. `expo install --check` pide `expo` 58.1.5, publicada ese mismo día: se queda en 58.1.3 hasta que cumpla los 7.

| Paquete | Versión | Licencia | Para qué |
|---|---|---|---|
| expo | 58.1.3 | MIT | Base de la app |
| expo-camera | 58.0.15 | MIT | Sacar las fotos |
| expo-image-manipulator | 58.0.16 | MIT | Achicar y enderezar cada foto |
| expo-file-system | 58.0.18 | MIT | Guardar las fotos en el teléfono |
| expo-sensors | 58.0.5 | MIT | Hacia dónde mira el teléfono |
| expo-speech | 58.0.4 | MIT | Voz del teléfono |
| expo-haptics | 58.0.8 | MIT | Toque al guardar una foto |
| expo-keep-awake | 58.0.4 | MIT | Pantalla prendida mientras se camina |
| expo-network | 58.0.6 | MIT | Saber si hay señal |
| expo-secure-store | 58.0.4 | MIT | Sesión en el almacén seguro |
| expo-crypto | 58.0.9 | MIT | Identificadores al azar |
| expo-font | 58.0.12 | MIT | Cargar la letra |
| expo-status-bar | 58.0.6 | MIT | Barra de arriba en claro |
| @expo-google-fonts/jost | 0.4.2 | MIT (código) y OFL-1.1 (letra) | Jost |
| jpeg-js | 0.4.4 | BSD-3-Clause | Leer los píxeles de la copia chica para juzgar la foto |
| react, react-dom | 19.3.0 | MIT | La que pide SDK 58; `apps/web` sigue en 19.3.1 |
| react-native | 0.88.2 | MIT | |
| react-native-safe-area-context | 5.11.1 | MIT | Márgenes del teléfono |
| react-native-svg | 15.16.0 | MIT | El 3D a lápiz, la vuelta y los íconos |
| react-native-web | 0.21.4 | MIT | Mirar las pantallas en un navegador |
| @supabase/supabase-js | 2.120.0 | MIT | Sesión y subida (apagada) |
