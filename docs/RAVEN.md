# ArquiAgent sobre Raven

[Raven](https://github.com/EverMind-AI/Raven) (EverMind, Apache-2.0, Python) es un "harness de harnesses": un agente anfitrión que orquesta agentes propios y de terceros con DAGs, MCP, memoria persistente (EverOS), skills, un programador de tareas (cron) y una UI web de tareas.

En ArquiAgent, Raven cumple **dos roles**.

## Rol 1 — Fábrica de desarrollo (build time)

Raven coordina a los agentes que **programan** ArquiAgent.

- **Raven-Code**: implementa. Incorpora automáticamente `AGENTS.md`, `CLAUDE.md` y `CONTEXT.md` del repo a cada turno, así que este repo ya está preparado.
- **Raven-Research**: investiga (formatos DXF, APIs de proveedores, precios de GPU).
- **Raven-Design**: interfaz del iPad, mockups y presentaciones para Techline.
- **Agentes de terceros por ACP** (Claude Code, Codex, etc.) si conviene usarlos para una tarea.
- **Tablero de tareas** (WebUI, `raven web`): columnas "Necesita tu decisión / Corriendo / Inactivo / Terminado". Una *Task Group* por hito de `ROADMAP.md`.

**Forma de trabajo sugerida:**
1. Cada hito de `ROADMAP.md` se entrega a Raven como un brief, con su criterio de aceptación copiado del roadmap.
2. Raven arma el DAG (investigar → implementar → verificar) y delega.
3. Las decisiones que cambian `DECISIONS.md` vuelven al dueño como "Necesita tu decisión".
4. Cada entrega termina en un PR; la revisión humana es obligatoria.

## Rol 2 — Cerebro de agentes en producción (run time)

Los agentes de ArquiAgent corren como **agentes Raven propios**, en `raven/agents/`, creados con:

```bash
raven agents new arquiagent-maqueta   # crea run.py, config.json, subagent.json, plugins/
```

Cada uno recibe solo las herramientas MCP que necesita.

| Agente | Qué hace | Herramientas MCP | Modelo |
|---|---|---|---|
| `arquiagent-levantamiento` | Convierte cortes y perfiles dibujados en parámetros 3D; detecta faltantes y pregunta | arquiagent-mcp | Visión, mediano |
| `arquiagent-assets` | Busca fichas, texturas y modelos 3D; registra fuente y licencia | arquiagent-mcp, Firecrawl MCP, API de Poly Haven / ambientCG | Mini |
| `arquiagent-maqueta` | Genera y corrige la escena: llama al generador determinista, escribe Sculta-Pipe para piezas faltantes, ubica el relleno | arquiagent-mcp, **Sculta MCP** (`sculta-mcp`) | Grande (Sculta rinde bien con Opus / Haiku 5.5 según su benchmark) |
| `arquiagent-cad` | Tareas pesadas del plano: limpiar DXF importado, normalizar capas y bloques, revisar cotas | arquiagent-mcp, **CADCraft MCP** (`cadcraft-cli mcp --headless`) | Mediano |
| `arquiagent-render` | Arma el paquete de escena, estima costo, encola el lote y verifica resultados; el despacho lo hace el servidor (D38) | arquiagent-mcp (`render.estimate`, `render.enqueue`, `render.status`; W27) | Mini |
| `arquiagent-entrega` (post MVP) | Borrador de PDF, fichas y cotización | arquiagent-mcp | Mediano |

**Raven-Oncall** supervisa los lotes de render nocturnos: reintentos, fallas y avisos. Solo despierta al humano si algo necesita juicio.

### DAG típico (Raven lo orquesta)

```
plano aprobado
   └─► arquiagent-levantamiento ──(humano confirma parámetros)──┐
                                                                ▼
                 arquiagent-assets  ∥  arquiagent-maqueta (geometría base)
                         └──────────────┬───────────┘
                                        ▼
                          maqueta pre-final → humano revisa (ciclo en 3D)
                                        ▼
                     arquiagent-render (encola) → Scheduler cron → Oncall supervisa
```

### Scheduler (lote de render)

Raven trae un Scheduler con cron. El lote se programa como un job con `--cron`:

```
--cron "0 0 * * 2"   # martes 00:00 (zona America/Santiago, confirmar cómo Raven maneja la zona horaria)
```

El job ejecuta `arquiagent-render`, que prepara el lote y su estimación. El despacho del lote **no lo hace un agente**: D38 prohíbe `render.dispatch_batch` a los agentes, así que lo dispara el servidor con el lote ya aprobado y su tope (se define en W27). **La lógica de costos y topes vive en el servidor**, no en el prompt del agente.

### Integración con la app

- `raven serve` expone el protocolo RPC por WebSocket. El backend de Next.js abre la sesión, envía la tarea y se suscribe a los eventos del turno (`confirm.request`, progreso).
- Las confirmaciones humanas (aprobar parámetros, aprobar maqueta) se muestran **en la app de ArquiAgent**, no en la UI de Raven. El arquitecto nunca ve Raven.
- El operador sí puede usar la WebUI de Raven para observar trayectorias, costos y fallas.

### Guardas

- Los agentes **solo crean propuestas** vía `proposal.create`. Aprobar es una acción humana en la app.
- Permisos de Raven en modo `ask` para herramientas con costo o efectos externos.
- Cada agente tiene confinadas sus carpetas de trabajo (CADCraft: `--automation-*-root`).
- **Evolver / Curator** (auto-mejora del harness): **apagado** en producción hasta tener un conjunto de evaluación propio. Activarlo después usando las métricas de aceptación de propuestas.

## Preparación (cuando se instale)

1. Instalar Raven en el VPS con Docker (`docker compose -f docker/docker-compose.yml up`) o desde el checkout, **fijando el commit**.
2. Configurar el proveedor de modelos en Raven (o heredar las credenciales del anfitrión).
3. Registrar los servidores MCP: `arquiagent-mcp`, `sculta-mcp`, `cadcraft-cli mcp --headless`, Firecrawl.
4. Crear los agentes con `raven agents new`, y por cada uno escribir su `soul.md` (identidad y reglas de `CONTEXT.md`) y su `config.json` (herramientas permitidas).
5. Spike S6 de `ROADMAP.md`: un agente, un MCP y un cron de prueba de punta a punta.

## Por qué no todo en Raven

- **Latencia**: el ciclo del lápiz necesita respuesta en segundos. Raven está pensado para tareas largas y de varios pasos.
- **Portabilidad**: si Raven cambia o se abandona, el dominio (arquiagent-mcp, ops-schema, workers) sigue intacto y se puede conectar otro harness.
