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
| D26 | 2026-12-11 | **Integración delegada**: el integrador (sesión de Claude Code que supervisa el dueño) hace merge de los PR con CI en verde y revisión independiente. El supervisor de paquetes también puede hacer merge automático con la misma compuerta (todos los checks en verde, revisión de Claude Code sin bloqueos y sin archivos protegidos). Los agentes de Raven nunca hacen merge | Delegado por el dueño el 2026-12-11 |
| D27 | 2026-12-11 | **Sin ramas apiladas**: un paquete arranca solo cuando sus dependencias están mergeadas en `main` | Los PR apilados causaron los conflictos de la primera ronda y obligan a construir sobre código no aprobado |
| D28 | 2026-12-11 | Exportación **DXF con `ezdxf`** (MIT), detrás de la interfaz de exportador. CADCraft queda solo para importar DWG. Afina D5 y D16 | CADCraft v0.21.0 pierde el XDATA con el ID estable (informe W06) |
| D29 | 2026-12-11 | **PDF a escala con viñeta**: se dibuja desde el DXF exportado con el add-on de dibujo de `ezdxf` y el backend de matplotlib (nunca PyMuPDF). **DWG fuera del MVP**: el DXF abre en cualquier CAD. Si un cliente exige DWG (Q14), se evalúa ODA File Converter aparte | D15: Techline no usa AutoCAD; licencias permisivas |
| D30 | 2026-12-11 | **Importar PDF** con `pdfplumber` (MIT) para vectores y `pypdfium2` (Apache-2.0/BSD-3) para rasterizar. Se reemplaza PyMuPDF (AGPL-3.0). El análisis corre en un subproceso con tiempo y memoria limitados. CADCraft no se usa para PDF | Licencia limpia; los PDF son entrada no confiable |
| D31 | 2026-12-11 | **Coordenadas**: el modelo (`plan-core`) usa mm con **eje Y hacia abajo**, como el SVG y la pantalla. Los importadores PDF y DXF y el exportador DXF invierten Y. Cada uno lleva un test con una figura asimétrica (en L) | Una sola convención; evita planos espejados |
| D32 | 2026-12-11 | La importación de PDF se valida con **PDF sintéticos de verdad conocida**. La meta de 80 % de muros se mide con el primer proyecto real del arquitecto y no bloquea el merge. No se buscan planos de terceros en internet | D15: no hay planos de referencia; licencias |
| D33 | 2026-12-11 | **Recintos** fuera de `ops` por ahora: la importación los entrega como sugerencia aparte. `room.add` entra al esquema cuando lo necesite el levantamiento (W20). Se acepta como limitación documentada que el detector omita muros cortos aislados (≤ 2,5 m); el arquitecto los agrega al revisar | Alcance del MVP |
| D34 | 2026-12-11 | **Roles**: `admin` (dueño), `operator`, `architect`, `trainer` (solo zona de entrenamiento) y `viewer`. El `architect` puede subir fondos y asociarlos o calibrarlos en los proyectos de su organización (actualiza `project.settings`). Borrar proyectos queda para `admin` y `operator` | El arquitecto es el usuario principal y no debe depender del dueño para empezar un plano |
| D35 | 2026-12-11 | **Archivos**: siempre por URL firmada (15 min para ver, 24 h para una entrega). Máximo 50 MB por archivo; tipos PDF, PNG, JPEG, WEBP, DXF y DWG. Importaciones con tope de 120 s y 200 000 entidades. Exportaciones en el bucket privado `exports` de Supabase Storage | PLAN A2 y SECURITY §4 |
| D36 | 2026-12-11 | **`arquiagent-mcp`, privacidad**: los agentes leen el documento de revisión y una lista blanca de campos técnicos del proyecto, solo de su organización. Nunca leen datos del cliente (nombre, dirección, contactos) ni costos internos. En producción, todo agente que procese planos de clientes usa API key de un proveedor que no entrena con los datos (D12, D25) | Regla 7 de CONTEXT |
| D37 | 2026-12-11 | **`arquiagent-mcp`, credenciales**: un token por agente, generado en el servidor con 32 bytes aleatorios. Se guarda como hash SHA-256, vence a los 90 días y se puede revocar. El límite de intentos va en el propio MCP: 10 fallos por IP en 5 min bloquean por 15 min | Trazabilidad por agente; Caddy estándar no limita intentos sin plugin |
| D38 | 2026-12-11 | **`arquiagent-mcp`, herramientas**: `plan.validate` y `revision.diff` llaman a `plan-core` por un puente CLI de Node (JSON por stdin/stdout); `plan-core` nunca se porta a Python. `catalog.draft_upsert` pasa a `catalog.draft_create` (solo crea borradores). `cad.export` no se expone a agentes. `render.*` espera a W27 y `render.dispatch_batch` sigue prohibido. `proposal.create` lleva clave de idempotencia | Una sola fuente de verdad; mínimo privilegio |
| D39 | 2026-12-11 | `asset.register`: el servidor calcula el SHA-256 del archivo. La licencia declarada queda `provisional` hasta que una persona la confirma | Regla 6 de CONTEXT |
| D40 | 2026-12-11 | **Cola de trabajos**: un trabajo `failed` se reintenta reabriendo la misma fila (vuelve a `queued`, suma un intento y guarda el error anterior). El worker confina toda ruta dentro de `<org_id>/`, al encolar y al ejecutar | Idempotencia y aislamiento entre organizaciones |
| D41 | 2026-12-11 | **Cadena de suministro**: `exclude-newer = "7 days"` en todo `[tool.uv]`, con excepciones fijadas (`ruff`, `datamodel-code-generator`, `psycopg`, `psycopg-binary`) que se revisan el 2026-12-28. `minimumReleaseAge` de pnpm sigue diferido hasta esa fecha. Las imágenes de CI se fijan por digest en W16. Dependabot: las versiones mayores (TypeScript 7, ESLint 10, `@types/node` 26) esperan un paquete de actualización planificado | Dependencias recién publicadas; el reloj del Mac de desarrollo estaba ~33 h atrasado |
| D42 | 2026-12-11 | El contrato de operaciones se versiona **dentro del repo** (`packages/ops-schema`), con test de contrato TypeScript ↔ Python | Monorepo; un solo lugar de verdad |
| D43 | 2026-12-11 | MFA (TOTP) en la app para `admin`: se implementa junto con el despliegue (W16). El dueño activa MFA ya en GitHub, Supabase y Vercel | Riesgo bajo mientras la app no está publicada |
| D44 | 2026-12-11 | **IA sin costo de API mientras no haya presupuesto**: `ai-adapter` suma proveedores por CLI que usan la suscripción del dueño, igual que Raven. `claude-cli` es el principal: `claude -p` sin herramientas (`--tools ""`) y con salida validada por `--json-schema`. `codex-cli` es la alternativa y solo procesa planos de clientes si se pueden desactivar sus herramientas; si no, queda para planos sintéticos. Corren solo en el servidor de trabajo donde la CLI tiene sesión (hoy el Mac), nunca en Vercel. Requisito de la regla 7: "Mejorar el modelo" desactivado en ChatGPT y "Help improve Claude" desactivado en Claude. Se pasa a API cuando haya presupuesto | Sin presupuesto para API. Riesgo informado al dueño: las suscripciones son personales y sus términos no contemplan este uso |
| D45 | 2026-12-11 | **GPU de render**: Modal es el principal (cobro por segundo, escala a cero, cron propio, nube de proveedores grandes y USD 30 al mes de crédito gratis en el plan Starter, que exige tarjeta registrada para usar GPU). L40S (48 GB) para render final y L4 (24 GB) para borradores. Runpod Serverless queda de respaldo. El Mac del dueño (M2, 8 GB) no es servidor de render. No se gasta nada hasta que el dueño apruebe el primer lote con tope. W26 a W28 se ajustan a esto al implementarse | Precios consultados el 2026-12-11: Modal L4 USD 0,74/h y L40S USD 1,99/h; Runpod Serverless 24 GB USD 0,75/h y 48 GB USD 1,89/h |
| D46 | 2026-12-11 | **Dónde corre cada parte**: la app web va en Vercel (previews locales en el Mac hasta tener buenos tests; después Vercel Pro). Datos, login y archivos van en Supabase. Los workers (`cad-worker`, `model-worker` con Sculta), la IA por CLI, `arquiagent-mcp` y los agentes de Raven corren en un servidor de trabajo: hoy el Mac, después un VPS (W16). Los renders corren solo en GPU en la nube, por lotes con tope | Vercel no ejecuta procesos largos ni CLIs con sesión iniciada |

## Preguntas abiertas

| # | Pregunta | Quién responde | Bloquea |
|---|---|---|---|
| Q4 | Primeros 10 equipos del catálogo (URL del producto) y lista de sitios de proveedores permitidos | Dueño | W07, W19 |
| Q7 | Validar el vocabulario de símbolos v0 con el arquitecto y reunir 30 croquis suyos | Arquitecto | W03 |
| Q12 | Rotar la clave de Firecrawl (quedó expuesta en un chat) | Dueño | — |
| Q14 | ¿Algún cliente o contratista exige DWG de AutoCAD? Si es así, probar con su archivo (ver D29) | Dueño | — |
| Q8 | ¿Lote semanal (martes) o diario? ¿Cuántas cámaras por proyecto? | Dueño | Hito 4 |
| Q9 | Proveedor de IA inicial para el spike S3 (probar 2–3 modelos mini) | Dueño (o resultado del spike) | S3 |
| Q10 | Hosting del VPS (Hetzner / Fly.io / Railway) y región | Dueño | S6 |
| Q11 | Cuánto tiempo toma hoy un proyecto (línea base para medir) | Dueño / arquitecto | Métrica |
