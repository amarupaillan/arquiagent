# AGENTS.md — Reglas para agentes que trabajan en ArquiAgent

Este archivo lo leen Claude Code, Raven-Code (Raven agrega `AGENTS.md`, `CLAUDE.md` y `CONTEXT.md` a cada turno) y cualquier otro agente de código.

## Antes de tocar código

1. Lee `CONTEXT.md` (dominio, glosario y reglas no negociables).
2. Lee `docs/PLAN.md` (plan maestro por áreas) y el documento de `docs/` que corresponda a la tarea.
3. Si la tarea cambia una decisión registrada en `docs/DECISIONS.md`, detente y pregunta.
4. Lee `docs/LEARNINGS.md`: errores que ya ocurrieron y la regla para no repetirlos. Si cometes uno nuevo que otro agente podría repetir, agrégalo ahí en el mismo PR.

## Idioma

- Documentación de producto y textos de interfaz: **español (Chile)**.
- Código, identificadores, commits y nombres de operaciones: **inglés**.

## Estructura del repo (monorepo)

```
arquiagent/
├── CONTEXT.md              # dominio (fuente de verdad)
├── AGENTS.md / CLAUDE.md   # reglas para agentes
├── docs/                   # producto, arquitectura, render, raven, roadmap, decisiones
├── apps/
│   ├── web/                # Next.js: app iPad del arquitecto + panel del operador + API
│   └── levanta/            # Expo: captura de una pieza con la cámara (Levanta v2, docs/levanta-v2/plan.md)
├── packages/
│   ├── ops-schema/         # esquema de operaciones CAD/3D (Zod + JSON Schema), compartido TS/Python
│   ├── plan-contract/      # contrato compartido 2D/3D: plano v2, órdenes, vista y correcciones
│   ├── plan-core/          # modelo semántico del plano: apply, invert, validate, render SVG (fuente de verdad)
│   ├── scene-core/         # plano → sólidos → maqueta: geometría, terminaciones, equipos y exportación con Sculta
│   ├── scene-view/         # visor 3D para el navegador y su laboratorio local
│   ├── scan-contract/      # formatos de Levanta v2: geometría sin escala, referencias y resultado v2
│   ├── scale-engine/       # de la forma al tamaño real: referencias, contradicciones e historial, sin IA
│   ├── scan-model/         # la IA arma el modelo limpio desde la geometría; Sculta lo construye
│   ├── scene-render/       # foto fija en el procesador, sin instalar nada
│   └── ai-adapter/         # adaptador de proveedores de IA (visión + texto), intercambiable
├── knowledge/              # guías cortas (formato Skill) que la IA recibe al leer y corregir planos
├── services/
│   ├── cad-worker/         # Python: CADCraft headless (MCP) + ezdxf para validar y exportar
│   ├── model-worker/       # Sculta CLI/MCP: plano + levantamiento → escena GLB + previsualización
│   ├── render-worker/      # Imagen Docker para Runpod Serverless: Blender + handler
│   ├── arquiagent-mcp/     # Servidor MCP propio: expone el dominio (proyectos, revisiones, ops) a los agentes
│   └── raven-bridge/       # puente entre la tabla agent_task y `raven serve`
├── raven/
│   ├── BRIEFS.md           # paquetes de trabajo W01–W28 para los agentes
│   └── agents/             # agentes Raven de ArquiAgent (creados con `raven agents new`)
├── supabase/               # migraciones, RLS, buckets, semilla, pruebas de permisos y tipos (W09)
├── patches/                # arreglos mínimos a dependencias de npm (pnpm patch), cada uno explicado en versions.lock.md
├── infra/                  # docker-compose del VPS, Caddy, despliegue
├── reference/              # material de Techline (DXF, catálogo, propuesta). NO va a git si tiene datos de clientes
└── spikes/                 # pruebas técnicas desechables (ver docs/ROADMAP.md)
```

Cada carpeta tiene un `README.md` que explica su responsabilidad. No crees carpetas fuera de este mapa sin actualizarlo.

## Reglas de ingeniería

- **El modelo semántico es la fuente de verdad** (`packages/plan-core`), no el DXF. El DXF, el SVG y el GLB se derivan de él.
- **Las operaciones son el contrato.** La IA nunca edita el plano directamente: emite operaciones de `packages/ops-schema` y `plan-core` las valida y aplica. Cualquier operación nueva se agrega primero al esquema, con sus tests.
- **Validación determinista.** Límites, unidades (mm), cotas, referencias a IDs y sumas de la cotización se validan en código. Un test por regla.
- **Proveedor de IA detrás de `ai-adapter`.** Prohibido importar un SDK de proveedor fuera de ese paquete.
- **Dependencias externas fijadas a versión exacta**: CADCraft, Sculta, Blender, Raven, imagen de Runpod. CADCraft está en pre-alpha y Raven cambia rápido.
- **Sculta es GPL-3.0**: se usa como proceso separado (CLI/MCP/HTTP), nunca enlazado dentro de nuestro código.
- **CADCraft**: si se hace un fork, hay que quitar la marca ArtCraft (requisito de su licencia de marca).
- **Nada de secretos en git.** Las claves van en `.env.local` o en el gestor de secretos del hosting. `reference/` con datos reales queda fuera del repo.
- **Gasto en la nube**: todo código que lance GPU o pague APIs debe pasar por el registro de costos y respetar el tope (ver `docs/RENDER_GPU.md`).
- **Revisiones inmutables.** Nunca se actualiza una revisión en el mismo lugar; se crea una nueva.

## Cómo verificar

- Antes de abrir un PR: merge de `origin/main` en tu rama, `pnpm install --frozen-lockfile`, y el mismo semgrep del workflow `Security` (ver `docs/LEARNINGS.md`).

- Web: `pnpm lint && pnpm test && pnpm typecheck` (por definir al crear `apps/web`).
- Python: `uv run pytest` en cada servicio.
- Geometría: exportar a DXF y reimportar debe devolver el mismo documento (tests de `services/cad-worker`), y `ezdxf` debe validar cada exportación.

## Lo que un agente nunca hace

- Aprobar revisiones, publicar entregas, enviar cotizaciones o correos.
- Hacer merge de un PR. Lo hace el integrador con CI en verde y revisión independiente (`docs/DECISIONS.md` D26).
- Apilar ramas: un paquete parte de `main` con sus dependencias ya mergeadas (D27).
- Lanzar renders o GPU fuera del lote aprobado, o sin tope.
- Usar assets sin licencia registrada.
- Subir planos de clientes a servicios que no estén listados en `CONTEXT.md`.
