# Decisiones y preguntas abiertas

Formato: fecha · decisión · motivo. Una decisión cambia solo con una nueva entrada que la reemplace.

## Decisiones

| # | Fecha | Decisión | Motivo |
|---|---|---|---|
| D1 | 2026-12-09 | Nombre del producto: **ArquiAgent** (reemplaza a "Agentline by Techline") | Pedido del dueño |
| D2 | 2026-12-09 | Producto interno de Techline; 1 a 3 usuarios en el piloto | Entrevista |
| D3 | 2026-12-09 | Next.js + TypeScript (web) · Postgres/Supabase · workers en Python y Rust | Entrevista |
| D4 | 2026-12-09 | Dispositivo principal: iPad + Apple Pencil (Safari); interpretación de manuscrito y voz desde v1 | Entrevista + pedido del arquitecto |
| D5 | 2026-12-09 | Motor CAD: **CADCraft** sin interfaz (MCP); el lienzo del iPad es propio | CADCraft no soporta lápiz y su interfaz egui no está pensada para iPad |
| D6 | 2026-12-09 | Geometría 3D: **Sculta** → GLB; render final: **Blender Cycles** | Sculta no hace render fotorrealista |
| D7 | 2026-12-09 | Orquestación agéntica y fábrica de desarrollo: **Raven** | Pedido del dueño |
| D8 | 2026-12-09 | El ciclo en tiempo real del lápiz **no** pasa por Raven (llamada directa al modelo mini) | Latencia |
| D9 | 2026-12-09 | Dominio expuesto a los agentes vía **arquiagent-mcp** propio | Portabilidad entre harnesses |
| D10 | 2026-12-09 | GPU: **Runpod Serverless, Secure Cloud**; lote los martes 00:00 (Chile) + render urgente con confirmación | Costo por segundo, escala a cero, privacidad |
| D11 | 2026-12-09 | Scraper: **Firecrawl** para fichas; texturas y HDRI desde Poly Haven / ambientCG (CC0) | Licencia clara, sin scraping innecesario |
| D12 | 2026-12-09 | Proveedor de IA intercambiable (`ai-adapter`); solo APIs comerciales que no entrenan con los datos | Entrevista |
| D13 | 2026-12-09 | Auth email + contraseña; interfaz neutra; CLP + IVA 19%; servicios USD 50–300/mes | Entrevista |
| D14 | 2026-12-09 | El arquitecto no usa Blender: edita la maqueta en el visor 3D de la app con el mismo ciclo de lápiz y voz | Curva de aprendizaje |
| D15 | 2026-12-10 | **Se parte de cero**: sin AutoCAD, sin planos ni catálogo previos. Reemplaza el criterio "reabre limpio en AutoCAD" por validación con `ezdxf` + visores gratuitos | Dicho por el dueño |
| D16 | 2026-12-10 | La fuente de verdad del plano es el **modelo semántico propio** (`plan-core`); CADCraft solo importa y exporta. Afina D5 | Respuesta inmediata en el iPad; el DXF no conoce muros ni vanos; el 3D sale del mismo modelo |
| D17 | 2026-12-10 | Capas de exportación propias (`A-MURO`, `A-VANO`, `E-EQUIPO`, …), definidas en `PLAN.md` A6 | No hay estándar previo de Techline |
| D18 | 2026-12-10 | Cola de trabajos en Postgres (`job` con `SKIP LOCKED`); sin Redis | Menos piezas que operar |
| D19 | 2026-12-10 | Modelos por defecto: Haiku 5.5 para interpretar, Sonnet 5.5 para reintentos y agentes medianos, Opus 5.5 para la maqueta; se confirma en el spike S3 | Costo y latencia |
| D20 | 2026-12-10 | Firecrawl conectado por MCP (`firecrawl-mcp@3`) y limitado a una lista de dominios permitidos | Pedido del dueño; control de gasto y de fuentes |
| D21 | 2026-12-10 | Tres formas de empezar un proyecto: en blanco, fondo de imagen o PDF con escala calibrada, o DXF/DWG importado | Consecuencia de D15 |
| D22 | 2026-12-10 | Repo: `github.com/amarupaillan/arquiagent` (privado). Dominio de pruebas: el `*.vercel.app` de Vercel | Dicho por el dueño |
| D23 | 2026-12-10 | Voz: **Deepgram** (API de voz a texto, streaming, español). Wispr Flow no sirve como API: su API de voz no acepta clientes nuevos y su MCP solo lee notas de reuniones. Mientras tanto, el arquitecto puede dictar con el **teclado de Wispr Flow en el iPad** dentro del campo de texto de la app | Investigado 2026-12-10 en api-docs.wisprflow.ai |
| D24 | 2026-12-10 | GPU: se mantiene **Runpod Serverless** (recomendación aceptada por el dueño, que no tenía preferencia) | Ver `RENDER_GPU.md` |
| D25 | 2026-12-10 | Modelos durante el desarrollo: Raven usa la **suscripción de ChatGPT (Codex) o de Claude** del dueño mediante inicio de sesión y delega código a Claude Code / Codex por ACP. La app desplegada usa **API key** de Anthropic (las suscripciones no se pueden usar dentro de un producto desplegado) | Términos de uso de los proveedores |

## Preguntas abiertas

| # | Pregunta | Quién responde | Bloquea |
|---|---|---|---|
| Q4 | Primeros 10 equipos del catálogo (URL del producto) y lista de sitios de proveedores permitidos | Dueño | W07, W19 |
| Q7 | Validar el vocabulario de símbolos v0 con el arquitecto y reunir 30 croquis suyos | Arquitecto | W03 |
| Q12 | Rotar la clave de Firecrawl (quedó expuesta en un chat) | Dueño | — |
| Q14 | ¿Algún cliente o contratista exige DWG de AutoCAD? Si es así, probar con su archivo | Dueño | W15 |
| Q8 | ¿Lote semanal (martes) o diario? ¿Cuántas cámaras por proyecto? | Dueño | Hito 4 |
| Q9 | Proveedor de IA inicial para el spike S3 (probar 2–3 modelos mini) | Dueño (o resultado del spike) | S3 |
| Q10 | Hosting del VPS (Hetzner / Fly.io / Railway) y región | Dueño | S6 |
| Q11 | Cuánto tiempo toma hoy un proyecto (línea base para medir) | Dueño / arquitecto | Métrica |
