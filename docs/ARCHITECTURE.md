# Arquitectura

> **Actualización 2026-12-10 (D16):** la fuente de verdad del plano es el modelo semántico de `packages/plan-core`. Aceptar una propuesta aplica las operaciones en TypeScript, sin pasar por CADCraft. `cad-worker` solo importa y exporta. Donde este documento diga lo contrario, manda `docs/PLAN.md`.

## Vista general

```
                          ┌──────────────────────────────────────────┐
 iPad (Safari) ──────────►│  apps/web  (Next.js, Vercel)              │
  Pencil + voz            │  · lienzo de tinta + plano SVG            │
                          │  · visor 3D (three.js / R3F, GLB)         │
 PC operador ────────────►│  · API: /interpret, /proposals, /renders  │
                          └───────┬─────────────┬───────────┬─────────┘
                                  │             │           │
             ciclo en tiempo real │             │ RPC (WS)  │ SQL / Storage
             (directo, < 3 s)     │             │           │
                ┌─────────────────▼───┐   ┌─────▼────────┐  ┌▼──────────────────┐
                │ packages/ai-adapter │   │ Raven        │  │ Supabase          │
                │ modelo mini visión  │   │ (raven serve)│  │ Postgres + Auth   │
                └─────────────────────┘   │ agentes      │  │ + Storage         │
                                          │ ArquiAgent   │  └───────────────────┘
                                          │ + Scheduler  │
                                          └──┬───┬───┬───┘
                                    MCP      │   │   │      MCP
              ┌──────────────────────────────┘   │   └───────────────────────┐
     ┌────────▼─────────┐   ┌────────────────────▼──┐   ┌───────────────────▼──┐
     │ arquiagent-mcp   │   │ cad-worker            │   │ model-worker         │
     │ dominio: proyec- │   │ CADCraft headless MCP │   │ Sculta CLI / MCP     │
     │ tos, revisiones, │   │ + ezdxf (validación)  │   │ → GLB + preview PNG  │
     │ ops, assets      │   └───────────────────────┘   └──────────────────────┘
     └──────────────────┘
              │ Firecrawl MCP · Poly Haven / ambientCG API
              ▼
     ┌─────────────────────────────────────────────┐
     │ render-worker (Runpod Serverless, GPU)       │
     │ Blender + Cycles: GLB + scene.json → PNG/EXR │
     └─────────────────────────────────────────────┘
```

**Hosting sugerido (piloto, USD 50–300 al mes):**
- `apps/web` en Vercel.
- Supabase (Postgres, Auth con email y contraseña, Storage).
- **Un VPS** (Hetzner, Fly.io o Railway; 4–8 vCPU, 16 GB) con Raven, cad-worker, model-worker y arquiagent-mcp en Docker Compose.
- Runpod Serverless para render.

## Dos caminos de IA, separados a propósito

1. **Ciclo en tiempo real (interpretar trazos y voz).** Next.js llama directo al `ai-adapter` con un modelo mini de visión. La meta es menos de 3 s por propuesta. **No pasa por Raven**: un harness multiagente agrega latencia y pasos innecesarios para una tarea de un solo paso.
2. **Trabajo de fondo (agéntico).** Levantamiento, búsqueda de assets, generación de maqueta, preparación y supervisión de renders, entrega. Corre en **Raven**, con agentes propios, herramientas MCP y cron. Puede tardar minutos y pedir confirmación humana.

## Componentes

### apps/web (Next.js + TypeScript)
- **Lienzo**: capa SVG del plano (exportado por CADCraft o dibujado desde las entidades) más una capa `<canvas>` de tinta con Pointer Events (presión, inclinación, `getCoalescedEvents`). Los trazos se suavizan con `perfect-freehand`.
- **Navegación**: dos dedos para zoom y desplazamiento; el Pencil dibuja. Ajuste a puntos y guías en el cliente.
- **Propuestas**: el fantasma se renderiza en el cliente desde las operaciones; el plano no cambia hasta aceptar.
- **Voz**: Web Speech API de Safari si es confiable en el iPad; si no, se graba audio y se transcribe con la API del proveedor (Whisper o equivalente).
- **Visor 3D**: react-three-fiber, que carga el GLB de la maqueta. Raya sobre una captura de la vista 3D para el ciclo en 3D.
- **API (route handlers)**: `/api/interpret`, `/api/proposals/:id/accept`, `/api/revisions`, `/api/renders`. Se comunica con Raven por el WebSocket de `raven serve`.

### packages/ops-schema
- Esquema único de operaciones (Zod en TS, exportado a JSON Schema para Python y para *structured output* del modelo).
- Operaciones 2D: `wall.add|delete|move|set_thickness`, `opening.add|delete`, `soffit.add`, `dim.set`, `equipment.place|move|remove`, `note.add`, `layer.set`.
- Operaciones de levantamiento: `section.add`, `ceiling.set`, `roof.set`, `duct.add`, `requirement.add`.
- Operaciones 3D: `scene.move|rotate|swap|delete`, `material.set`, `camera.set`.
- Cada operación referencia **IDs de entidad**, nunca coordenadas sueltas de otra entidad.

### packages/ai-adapter
- Interfaz única: `interpret(intent, context) → Proposal`. Provee también `transcribe(audio)`, `describe(image)` y `complete(prompt)`.
- Proveedores intercambiables (Anthropic, OpenAI, Google). Ruteo por tarea: **mini** (Haiku / Flash / GPT-mini) para interpretar; **grande** para generar escenas Sculta y redactar.
- Registra costo y latencia por llamada.

### services/cad-worker (Python + CADCraft)
- Corre `cadcraft-cli mcp --headless` con carpetas confinadas (`--automation-read-root`, `--automation-write-root`).
- Traduce operaciones a comandos de CADCraft (`execute` con JSON, `query_entities`, `render` → PNG/SVG).
- **Mapa ID ↔ handle**: CADCraft identifica entidades por *handle*; nosotros guardamos el ID estable en Postgres y en XDATA del DXF.
- **ezdxf** como validador independiente: tras cada exportación, relee el DXF y compara unidades, capas, cotas y bloques.
- **Plan B**: si CADCraft falla el spike S1, el motor pasa a ezdxf puro y CADCraft queda solo para renderizar el plano.

### services/model-worker (Sculta)
- Entrada: revisión de plano + levantamiento + equipos con dimensiones.
- Un **generador determinista** (nuestro código) produce `Sculta-Pipe` para la arquitectura (muros con vanos por booleanos, cielo, cenefas, techo). El agente de maqueta (LLM) solo escribe Sculta-Pipe para piezas sin modelo (equipos genéricos a escala) y la ubicación del relleno.
- Salidas: `scene.glb` (partes con nombre = ID de entidad), previsualización PNG de 4 vistas (milisegundos, sin GPU) y blueprint SVG.
- Validación: `--strict` (hermético, sin geometría no-manifold), `clearance()` entre equipos y muros, `lint`.

### services/render-worker (Blender en Runpod)
Ver `RENDER_GPU.md`.

### services/arquiagent-mcp
Servidor MCP propio y **contrato estable** entre los agentes y el dominio. Herramientas: `project.get`, `revision.get|diff`, `proposal.create` (los agentes solo crean propuestas; no aprueban), `asset.search|register`, `catalog.lookup`, `render.estimate|enqueue`, `cost.ledger`.
Así los agentes de Raven (o cualquier otro harness) no tocan la base de datos directo, y cambiar de harness no rompe el dominio.

## Modelo de datos (Postgres, resumido)

```
organization ─< user (role: admin | architect | operator | viewer)
project (client, name, status) ─< revision (kind: plan|survey|scene, parent_id, status: draft|ready|approved, created_by, approved_by)
revision ─< entity (stable_id, type, props jsonb, cad_handle)
revision ─< stroke (points jsonb, pressure, page: plan|section|scene_view)
intent (strokes[], transcript, snapshot_url) ─1 proposal (ops jsonb, status: pending|accepted|rejected|edited, model, cost)
asset (kind: texture|model|datasheet, source_url, license, fetched_at, provisional)
equipment (catalog: brand, sku, dims_mm, requirements jsonb, asset_ids[])
render_job (scene_revision_id, camera, settings, idem_key, status, est_cost, real_cost, batch_id, output_url)
render_batch (scheduled_at, cap_usd, status, provider, gpu_type, total_cost)
cost_ledger (source: llm|gpu|scrape, ref_id, usd, at)
```

## Ciclo en tiempo real: secuencia

1. El cliente agrupa trazos y transcripción → `POST /api/interpret` con: trazos (vectores), un recorte PNG de la zona (plano + tinta), la lista de entidades cercanas (ID, tipo, geometría simplificada) y la escala.
2. `ai-adapter` → modelo mini con *structured output* según `ops-schema`. Devuelve operaciones o una pregunta.
3. El validador (TS, determinista) revisa IDs existentes, unidades, límites y que las cotas cierren. Si falla, intenta una corrección y si no, devuelve la pregunta.
4. El cliente dibuja el fantasma. Al aceptar → `plan-core` aplica las operaciones → nueva revisión → SVG actualizado al instante. La exportación a DXF corre después, en segundo plano.

## Seguridad

- Supabase RLS por organización y proyecto.
- Los workers exponen solo la red interna del VPS; arquiagent-mcp exige un token.
- Secretos en el hosting, nunca en el repo.
- Los planos de clientes viajan solo a los proveedores de `CONTEXT.md`.

## Riesgos técnicos conocidos

| Riesgo | Mitigación |
|---|---|
| CADCraft en pre-alpha (≈38% "listo para trabajo real", fallas con DWG grandes) | Versión fijada; validación con ezdxf; plan B con ezdxf puro; usar solo el subconjunto de entidades de Techline |
| CADCraft no soporta lápiz y su interfaz web (egui) no está pensada para iPad | No usamos su interfaz: el lienzo es nuestro y CADCraft corre sin interfaz |
| Sculta es GPL-3.0 | Solo como proceso separado; herramienta interna |
| Sculta modela mallas, no materiales fotorrealistas | El GLB pasa a Blender para materiales y render |
| Raven es nuevo y cambia rápido | Dominio en arquiagent-mcp (portable); versión fijada; el ciclo en tiempo real no depende de Raven |
| Precisión de la IA con gestos libres | Vocabulario cerrado, confirmación obligatoria, métricas de aceptación por gesto |
