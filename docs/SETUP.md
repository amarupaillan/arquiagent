# Puesta en marcha: cuentas, claves y pasos

Esta es la lista de todo lo que hay que crear y los pasos que ejecuta el dueño para que los agentes de Raven empiecen a trabajar.

Regla: **ninguna clave se escribe en el chat ni en el repo.** Van en `.env.local` (tu máquina), en Vercel, en el `.env` del VPS y en los secretos de GitHub.

> La clave de Firecrawl ya se compartió en un chat. Conviene rotarla en el panel de Firecrawl y actualizar `.env.local` y la configuración del MCP.

## 1. Cuentas y servicios

### Obligatorios para empezar (Hito 0 y 1)

| # | Servicio | Para qué | Qué crear | Costo aproximado |
|---|---|---|---|---|
| 1 | **GitHub** | Código, CI, imágenes Docker (GHCR) | Repo privado `arquiagent`; token con permisos `repo` y `write:packages` | Gratis |
| 2 | **Supabase** | Base de datos, login, archivos, tiempo real | 1 proyecto `arquiagent-prod`, región São Paulo | Gratis para empezar; Pro USD 25/mes |
| 3 | **Vercel** | Alojar la app web | 1 proyecto conectado al repo, carpeta `apps/web` | Gratis para empezar; Pro USD 20/mes |
| 4 | **Anthropic (API)** | Modelos de IA dentro de la app desplegada | Clave de API con límite de gasto mensual. Durante el desarrollo, Raven usa tu suscripción (ver D25) | Según uso; estimado USD 20–60/mes |
| 5 | **Deepgram** | Transcribir lo que dice el arquitecto (Wispr Flow no ofrece API abierta) | Clave de API | Crédito inicial gratis; luego menos de USD 5/mes |
| 6 | **VPS** | Raven, workers y `arquiagent-mcp` | Hetzner CPX41 o similar (8 vCPU, 16 GB, Ubuntu 24.04) | USD 30–40/mes |
| 7 | **Dominio** | Para pruebas se usa el `*.vercel.app`; el VPS usa su IP o un subdominio gratuito | Nada por ahora | — |
| 8 | **Firecrawl** | Fichas de equipos | Ya existe; rotar la clave | Según el plan contratado |

### Necesarios más adelante

| # | Servicio | Para qué | Cuándo | Costo aproximado |
|---|---|---|---|---|
| 9 | **Runpod** | GPU para el render | Spike S5 / Hito 4 | Saldo inicial USD 10–25 |
| 10 | **Sentry** | Errores de la app y los workers | Hito 1 | Gratis |
| 11 | **Resend** (o SMTP) | Correos: invitaciones, avisos de lote | Hito 1 | Gratis |
| 12 | **Sketchfab** | Modelos 3D de relleno con licencia CC | Hito 3 | Gratis (token de API) |
| 13 | **Tailscale** | Entrar al VPS sin abrir puertos | Opcional | Gratis |
| 14 | Segundo proveedor de IA (Google u OpenAI) | Comparar modelos en el spike S3 | Opcional | Según uso |

Sin clave: Poly Haven y ambientCG (APIs públicas, CC0).

**Total estimado del piloto:** USD 80–190 al mes, dentro del rango acordado de USD 50–300.

### Herramientas en tu Mac

Node 22, pnpm, Python 3.12, `uv`, Docker Desktop, Supabase CLI, GitHub CLI (`gh`), Rust (`rustup`), Blender (para probar renders en local) y Raven.

## 2. Bases de datos y almacenamiento

| Qué | Dónde | Notas |
|---|---|---|
| Postgres principal | Supabase | Todas las tablas de `docs/DATA_MODEL.md`. También es la cola de trabajos |
| Postgres local | Supabase CLI (Docker) | Para desarrollo y tests |
| Archivos | Supabase Storage | 6 buckets privados: `sources`, `exports`, `scenes`, `renders`, `assets`, `snapshots` |
| Memoria de Raven | En el VPS (EverOS, archivos locales) | La administra Raven; respaldar la carpeta `~/.raven` |
| Caché de assets del render | Volumen de red de Runpod | Texturas y HDRI comunes, para no descargarlos en cada lote |

No se necesita Redis, ni base vectorial, ni una segunda base.

## 3. APIs que usa la plataforma

| API | Quién la llama | Clave |
|---|---|---|
| Anthropic Messages | `packages/ai-adapter`, Raven | `ANTHROPIC_API_KEY` |
| Voz a texto | `/api/transcribe` | `STT_API_KEY` |
| Supabase (REST, Auth, Storage, Realtime) | Web, workers | `SUPABASE_*` |
| Firecrawl (MCP y REST) | Agente de assets | `FIRECRAWL_API_KEY` |
| Poly Haven, ambientCG | Agente de assets, `model-worker` | — |
| Sketchfab Data API | Agente de assets | `SKETCHFAB_TOKEN` |
| Runpod Serverless | `arquiagent-mcp` (render) | `RUNPOD_API_KEY` |
| Raven RPC (WebSocket) | `raven-bridge` | `RAVEN_RPC_TOKEN` |
| `arquiagent-mcp` (HTTP) | Agentes de Raven | `ARQUIAGENT_MCP_TOKEN` (uno por agente, D37) |
| CADCraft MCP, Sculta MCP | Agentes y workers (stdio, locales) | — |
| Resend | Avisos | `RESEND_API_KEY` |
| Sentry | Todos | `SENTRY_DSN` |

## 4. Variables de entorno

Plantilla completa en `.env.example`. Dónde va cada una:

| Variable | `.env.local` | Vercel | VPS | GitHub |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✓ | ✓ | | |
| `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | ✓ | ✓ | ✓ | |
| `AGENT_DATABASE_URL` (rol `agent_role`) | | | ✓ | |
| `ANTHROPIC_API_KEY` | ✓ | ✓ | ✓ | |
| `STT_PROVIDER`, `STT_API_KEY` | ✓ | ✓ | | |
| `FIRECRAWL_API_KEY` | ✓ | | ✓ | |
| `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT_ID` | | | ✓ | |
| `RENDER_CALLBACK_SECRET` | | ✓ | ✓ | |
| `RAVEN_RPC_URL`, `RAVEN_RPC_TOKEN` | | | ✓ | |
| `ARQUIAGENT_MCP_URL`, `ARQUIAGENT_MCP_TOKEN` (uno por agente) | | | ✓ | |
| `ARQUIAGENT_MCP_ASSET_DIR`, `ARQUIAGENT_ADMIN_DATABASE_URL` (solo la CLI de tokens) | | | ✓ | |
| `SKETCHFAB_TOKEN` | | | ✓ | |
| `SENTRY_DSN`, `RESEND_API_KEY` | ✓ | ✓ | ✓ | |
| `GHCR_TOKEN`, `VERCEL_TOKEN`, `VPS_SSH_KEY` | | | | ✓ |

## 5. Pasos que ejecutas tú, en orden

### Paso 1 — Repositorio (10 min)
1. Crea el repo privado `arquiagent` en GitHub.
2. En esta carpeta: confirma los cambios y sube `main`.
3. Protege `main`: exige PR y que el CI pase.

### Paso 2 — Claves mínimas (20 min)
1. Anthropic: crea la clave y fija un límite de gasto mensual (por ejemplo USD 60).
2. Supabase: crea el proyecto y copia la URL, la clave `anon`, la clave `service_role` y la cadena de conexión.
3. Copia `.env.example` a `.env.local` y complétalo.
4. Firecrawl: rota la clave y actualízala.

### Paso 3 — Raven en tu Mac, como fábrica de desarrollo (30 min)
1. Instala Raven. Antes de ejecutar el instalador, revisa el script:
   ```bash
   curl -fsSL https://raven.evermind.ai/install.sh -o /tmp/raven-install.sh && less /tmp/raven-install.sh
   bash /tmp/raven-install.sh
   ```
   Alternativa sin instalar nada en el sistema: `git clone` de Raven y `docker compose -f docker/docker-compose.yml up`.
2. En la configuración inicial, conecta el modelo con tu clave de Anthropic y deja que los agentes incluidos hereden ese modelo.
3. Anota el commit o la versión instalada en `versions.lock.md`.
4. Abre la interfaz con `raven web`.
5. Registra el MCP de Firecrawl en Raven (mismo comando y clave que en Claude Code; la forma exacta está en la documentación de Raven, sección de conectores y MCP).

### Paso 4 — Poner a trabajar a los agentes (5 min por paquete)
1. Abre una conversación en Raven con el directorio de trabajo apuntando a esta carpeta. Raven-Code lee solo `AGENTS.md`, `CLAUDE.md` y `CONTEXT.md`.
2. Abre `raven/BRIEFS.md` y pega el **mensaje de arranque** que está al inicio.
3. Entrega los paquetes en el orden indicado. Los que no dependen entre sí se pueden lanzar en paralelo.
4. Revisa la columna "Necesita tu decisión" del tablero de tareas una o dos veces al día.
5. Cada paquete termina en un PR. Revísalo y apruébalo tú.

### Paso 5 — Lo que necesito del arquitecto (durante el Hito 0)
1. Su iPad y Pencil 30 minutos, para el spike S2 (probar el lienzo).
2. **30 croquis** suyos sobre cualquier planta: cómo marca "botar muro", "muro nuevo", "puerta", "cenefa", "equipo". Sirven para el spike S3 y para ajustar el vocabulario de símbolos.
3. Su visto bueno al vocabulario de `docs/PRODUCT.md`.

### Paso 6 — Infraestructura de producción (antes de cerrar el Hito 1)
1. VPS: crea el servidor, instala Docker y configura SSH con clave.
2. DNS: `app.<dominio>` → Vercel; `agents.<dominio>` → VPS.
3. Vercel: conecta el repo, define las variables y despliega.
4. VPS: `docker compose up -d` con `infra/docker-compose.yml` (lo genera el paquete W16).
5. Runpod: crea la cuenta, carga saldo y genera la clave (para el spike S5).

## 6. Lo que todavía falta decidir

Ver `docs/DECISIONS.md`, sección de preguntas abiertas. Ninguna bloquea el arranque del Hito 0.
