# Paquetes de trabajo para los agentes de Raven

> **En pausa (2026-12-11).** Manda la decisión D50, "Versión simple primero" (`docs/DECISIONS.md`). Estos paquetes quedan como referencia y no se lanzan. No empieces nada de aquí sin que el dueño lo pida.

Cada paquete es un encargo autocontenido. Se entrega a Raven tal cual, en el orden indicado. Cada uno termina en **un PR** que revisa una persona.

## Mensaje de arranque (pegar una vez al abrir la conversación en Raven)

```text
Vas a construir ArquiAgent en este repositorio. Antes de cualquier tarea:
1. Lee CONTEXT.md, AGENTS.md y docs/PLAN.md completos.
2. Para cada paquete que te entregue, lee además las secciones de docs/ que el paquete indique.
Reglas:
- Un paquete = una rama `w<NN>-<nombre>` = un PR. No mezcles paquetes.
- No cambies decisiones de docs/DECISIONS.md. Si un paquete choca con una, detente y pregúntame.
- Fija versiones exactas de toda dependencia externa y anótalas en versions.lock.md.
- Nunca escribas claves en el repo. Usa las variables de .env.example.
- Todo paquete entrega tests y deja el CI en verde.
- Al terminar, resume: qué quedó hecho, cómo lo verificaste, qué no pudiste hacer y qué decisión necesitas de mí.
- No lances GPU, no compres servicios y no llames a APIs de pago fuera de lo que el paquete autoriza.
Cuando estés listo, responde solo "Listo" y espera el primer paquete.
```

## Mapa de paquetes

| Paquete | Hito | Agente de Raven | Depende de | Necesita del dueño |
|---|---|---|---|---|
| W01 Fundaciones del monorepo | 0 | Raven-Code | — | Repo en GitHub |
| W02 Spike S2: tinta en el iPad | 0 | Raven-Code | W01 | iPad del arquitecto 30 min |
| W03 Spike S3: interpretación | 0 | Raven-Code + Raven-Research | W01 | Clave de Anthropic; 30 croquis |
| W04 Spike S4: maqueta con Sculta | 0 | Raven-Code | W01 | — |
| W05 Spike S5: render en Runpod | 0 | Raven-Code | W04 | Cuenta y saldo de Runpod; autorizar hasta USD 5 |
| W06 Spike S1: CADCraft sin interfaz | 0 | Raven-Code | W01 | — |
| W07 Spike S7: Firecrawl y assets | 0 | Raven-Research + Raven-Code | W01 | Clave de Firecrawl; 4 URL de equipos |
| W08 Spike S6: agente propio en Raven | 0 | Raven-Code | W01 | — |
| W09 Base de datos, RLS y login | 1 | Raven-Code | W01 | Proyecto de Supabase |
| W10 `ops-schema` y `plan-core` | 1 | Raven-Code | W01 | — |
| W11 Esqueleto web y proyectos | 1 | Raven-Code + Raven-Design | W09 | — |
| W12 Lienzo del iPad | 1 | Raven-Code + Raven-Design | W02, W10, W11 | Prueba con el arquitecto |
| W13 `ai-adapter`, interpretar y voz | 1 | Raven-Code | W03, W10 | Clave de voz a texto |
| W14 Propuestas, revisiones e historial | 1 | Raven-Code | W12, W13 | — |
| W15 Cola de trabajos y `cad-worker` | 1 | Raven-Code | W06, W10 | — |
| W16 Infraestructura y despliegue | 1 | Raven-Code | W11, W15 | VPS, dominio, Vercel |
| W17 `arquiagent-mcp` | 2 | Raven-Code | W09, W15 | — |
| W18 `raven-bridge` y tareas de agentes | 2 | Raven-Code | W08, W17 | — |
| W19 Catálogo y agente de assets | 2 | Raven-Code | W07, W17, W18 | Lista de dominios permitidos |
| W20 Levantamiento | 2 | Raven-Code + Raven-Design | W14, W18 | Prueba con el arquitecto |
| W21 Importación de DXF con agente | 2 | Raven-Code | W15, W18 | Un DXF cualquiera de prueba |
| W22 Generador de maqueta | 3 | Raven-Code | W04, W20 | — |
| W23 Agente de maqueta y ambientación | 3 | Raven-Code | W19, W22 | — |
| W24 Visor 3D y edición | 3 | Raven-Code + Raven-Design | W22, W14 | Prueba con el arquitecto |
| W25 Agente de control de calidad | 3 | Raven-Code | W18 | — |
| W26 Imagen del worker de render | 4 | Raven-Code | W05 | — |
| W27 Cola de render, lotes y topes | 4 | Raven-Code | W17, W26 | Definir topes y horario |
| W28 Panel de renders y costos | 4 | Raven-Code + Raven-Design | W27 | — |

**En paralelo desde el primer día:** W02, W03, W04, W06, W07 y W08 (después de W01). W09 y W10 también pueden empezar apenas termine W01.

---

## Hito 0 — Fundaciones y spikes

### W01 — Fundaciones del monorepo
- **Leer:** `AGENTS.md`, `docs/PLAN.md` A0.
- **Hacer:** pnpm workspaces + Turborepo; `uv` workspace para Python; TypeScript estricto; ESLint, Prettier, Ruff y mypy; Vitest y pytest con un test de ejemplo por paquete; GitHub Actions (lint, tipos, tests); `versions.lock.md`; `apps/web` con Next.js (App Router) vacío que compila.
- **Aceptación:** `pnpm i && pnpm lint && pnpm typecheck && pnpm test` y `uv sync && uv run pytest` pasan en limpio; CI en verde.

### W02 — Spike S2: tinta en el iPad
- **Leer:** `docs/PLAN.md` A4.
- **Hacer:** en `spikes/s2-ink/`, una página Next.js con un SVG de planta de prueba y un lienzo de tinta: Pointer Events, lápiz dibuja, dedos navegan, `getCoalescedEvents`, `perfect-freehand`, deshacer. Mostrar en pantalla los FPS y la cantidad de puntos por trazo. Desplegar una vista previa en Vercel.
- **Aceptación:** guía de prueba de 10 pasos para el arquitecto y un informe con sus observaciones. Decisión registrada: ¿web en Safari alcanza, o hace falta una app nativa?
- **Humano:** probar en el iPad real.

### W03 — Spike S3: interpretación
- **Leer:** `docs/PLAN.md` A5; `docs/PRODUCT.md` (vocabulario).
- **Hacer:** en `spikes/s3-interpret/`, un banco de pruebas: 30 casos (imagen del recorte + trazos + respuesta esperada en operaciones). Mientras llegan los croquis reales, generar casos sintéticos. Script que corre cada caso contra `claude-haiku-5-5` y `claude-sonnet-5-5` con salida estructurada, y mide acierto, latencia y costo. Probar dos variantes: solo imagen, e imagen + trazos vectoriales + preclasificador geométrico.
- **Aceptación:** tabla comparativa y recomendación de modelo y de formato de prompt. Meta: 85% de acierto, p95 < 3 s, < USD 0,01 por caso.
- **Gasto autorizado:** hasta USD 10 en llamadas al modelo.

### W04 — Spike S4: maqueta con Sculta
- **Leer:** `docs/PLAN.md` A9; README y `SKILL.md` de Sculta.
- **Hacer:** en `spikes/s4-sculta/`, un script que toma un JSON de planta (4 muros, 1 puerta, 1 ventana, cielo a 2650 mm, 1 cenefa, 4 equipos como cajas) y genera Sculta-Pipe, lo evalúa con `--strict` y exporta `scene.glb` y la previsualización PNG. Página mínima con three.js que carga el GLB.
- **Aceptación:** GLB hermético; medidas del GLB iguales al JSON (test); abre en three.js y en Blender. Informe de límites encontrados (techos inclinados, booleanos de vanos, nombres de partes).

### W05 — Spike S5: render en Runpod
- **Leer:** `docs/RENDER_GPU.md`.
- **Hacer:** en `spikes/s5-render/`, un Dockerfile con Blender fijado y un `handler.py` de Runpod Serverless que recibe la URL de un GLB y un `scene.json`, renderiza una cámara con Cycles + OptiX + denoiser y devuelve la imagen. Probar primero en local con CPU. Luego desplegar el endpoint y renderizar el GLB de W04.
- **Aceptación:** imagen correcta; tabla con arranque en frío, segundos de render, memoria de video y costo real, para RTX 4090 en calidad `borrador` y `final`.
- **Gasto autorizado:** hasta USD 5. Eliminar o dejar en cero workers al terminar, y confirmarlo en el informe.

### W06 — Spike S1: CADCraft sin interfaz
- **Leer:** `docs/PLAN.md` A6; README y `docs/mcp.md` de CADCraft.
- **Hacer:** en `spikes/s1-cadcraft/`, obtener `cadcraft-cli` (binario de la versión fijada). Script en Python que: crea un dibujo, dibuja la planta de W04 con capas y cotas mediante comandos JSON, guarda DXF 2018, DWG 2018 y PDF, y lo relee con `ezdxf`. Probar también abrir dos DXF públicos de plantas y listar qué se pierde.
- **Aceptación:** informe con lo que funciona y lo que no; comparación automática de entidades entre lo escrito y lo releído; recomendación: CADCraft para exportar, o `ezdxf` puro.

### W07 — Spike S7: Firecrawl y assets
- **Leer:** `docs/PLAN.md` A8.
- **Hacer:** en `spikes/s7-assets/`, un script que con Firecrawl extrae de 4 páginas de producto: marca, modelo, medidas y requerimientos, con un esquema fijo. Otro script que descarga de Poly Haven y ambientCG una textura de piso, una de muro, una de acero y un HDRI, y guarda licencia y sha256.
- **Aceptación:** 4 de 4 fichas con medidas correctas (verificadas a mano); costo en créditos de Firecrawl por ficha; assets con licencia registrada.

### W08 — Spike S6: agente propio en Raven
- **Leer:** `docs/RAVEN.md`; `agents/README.md` y `agents/BUILDING.md` de Raven.
- **Hacer:** en `spikes/s6-raven/`, un servidor MCP de juguete con dos herramientas (`ping`, `note.create` que escribe un archivo). Un agente creado con `raven agents new arquiagent-demo` que solo puede usar ese MCP. Un cron de prueba cada 2 minutos. Un script cliente que abre una sesión en `raven serve` por WebSocket, envía una tarea y recibe los eventos.
- **Aceptación:** el cron dispara al agente, el agente llama al MCP y el cliente recibe el resultado. Documentar los comandos exactos, el formato de configuración de MCP en Raven y cómo maneja la zona horaria el cron.

---

## Hito 1 — Plano

### W09 — Base de datos, RLS y login
- **Leer:** `docs/DATA_MODEL.md`; `docs/PLAN.md` A1 y A15.
- **Hacer:** migraciones de Supabase con todo el esquema; disparadores de inmutabilidad y de obsolescencia; políticas RLS por rol; rol `agent_role`; buckets; datos semilla (una organización, un proyecto de ejemplo); tipos de TypeScript generados.
- **Aceptación:** tests que prueban cada política (un `viewer` no escribe, un agente no aprueba, otra organización no lee).

### W10 — `ops-schema` y `plan-core`
- **Leer:** `docs/PLAN.md` A3.
- **Hacer:** `packages/ops-schema` (Zod, exportación a JSON Schema, tipos para Python). `packages/plan-core`: tipos de entidades, `apply`, `invert`, `validate`, unión de extremos, vanos alojados, cotas que mueven geometría, detección de recintos, `render` a SVG.
- **Aceptación:** más de 100 tests; `apply` + `invert` devuelve el documento original; pruebas con propiedades aleatorias para las operaciones de muros.

### W11 — Esqueleto web y proyectos
- **Leer:** `docs/PLAN.md` A1, A2 y A16.
- **Hacer:** login, recuperación de contraseña, lista de proyectos, crear proyecto (en blanco, con imagen o PDF de fondo y calibración de escala), subida a Storage, panel `/admin` con proyectos y usuarios. Interfaz neutra con shadcn/ui, en español.
- **Aceptación:** flujo completo con Playwright: entrar, crear proyecto, subir fondo y calibrar la escala.

### W12 — Lienzo del iPad
- **Leer:** `docs/PLAN.md` A4; informe de W02.
- **Hacer:** `/p/[projectId]/plan` con las tres capas, herramientas, selección, tinta guardada en IndexedDB y sincronizada, agrupación de trazos en intenciones, PWA instalable.
- **Aceptación:** Playwright con puntero tipo lápiz; la tinta sobrevive a recargar sin red; prueba con el arquitecto.

### W13 — `ai-adapter`, interpretar y voz
- **Leer:** `docs/PLAN.md` A5; informe de W03.
- **Hacer:** `packages/ai-adapter` (proveedor Anthropic, interfaz para otros, registro de costo y latencia). `/api/interpret` con el flujo de 7 pasos. Preclasificador geométrico. Ajuste a puntos, ejes y ángulos. `/api/transcribe`. Inserción en `cost_ledger`.
- **Aceptación:** el banco de pruebas de W03 corre como test de regresión y cumple las metas.

### W14 — Propuestas, revisiones e historial
- **Leer:** `docs/PLAN.md` A2 y A5.
- **Hacer:** fantasma de la propuesta, botones ✓ ✎ ✗, edición de propiedades, preguntas con opciones, aceptar crea una revisión, deshacer y rehacer, historial con comparación visual, estados `ready` y `approved`, ejemplos aprendidos de las correcciones, panel de métricas de aceptación.
- **Aceptación:** flujo de punta a punta: rayar, proponer, aceptar, deshacer, aprobar.

### W15 — Cola de trabajos y `cad-worker`
- **Leer:** `docs/PLAN.md` A6 y A14; informe de W06.
- **Hacer:** tabla `job` con consumidor genérico en Python (latido, reintentos, idempotencia). `services/cad-worker`: exportar a DXF, DWG y PDF con las capas definidas, bloques de equipos, XDATA con los ID; validación con `ezdxf`; importar DXF/DWG a calco vectorial. Botón "Exportar" en la web.
- **Aceptación:** ida y vuelta exacta sobre nuestras entidades; matar el worker a mitad de un trabajo no pierde ni duplica.

### W16 — Infraestructura y despliegue
- **Leer:** `docs/ARCHITECTURE.md`; `docs/SETUP.md`.
- **Hacer:** `infra/docker-compose.yml` (Caddy, Raven, `cad-worker`, `model-worker`, `arquiagent-mcp`, `raven-bridge`), imágenes en GHCR, despliegue por GitHub Actions, respaldo semanal de Storage, guía `infra/README.md` paso a paso.
- **Aceptación:** servidor nuevo operativo siguiendo solo la guía; ningún puerto de worker expuesto.

---

## Hito 2 — Levantamiento

### W17 — `arquiagent-mcp`
- **Leer:** `docs/PLAN.md` A12.
- **Hacer:** servidor MCP con las herramientas de la tabla, rol `agent_role`, token, registro en `agent_action_log`.
- **Aceptación:** test que demuestra que no existe forma de aprobar ni aceptar desde el MCP.

### W18 — `raven-bridge` y tareas de agentes
- **Leer:** `docs/PLAN.md` A13; `docs/RAVEN.md`; informe de W08.
- **Hacer:** servicio que toma filas de `agent_task`, abre la sesión en Raven, copia el progreso y el costo, y maneja las preguntas al humano. Vista `/admin/agentes` y aviso en el iPad cuando un agente pregunta algo.
- **Aceptación:** una tarea lanzada desde la app se ve avanzar en tiempo real y termina.

### W19 — Catálogo y agente de assets
- **Leer:** `docs/PLAN.md` A8; informe de W07.
- **Hacer:** pantallas de catálogo y assets; alta manual, por URL y por búsqueda; agente `arquiagent-assets` con Firecrawl limitado a la lista de dominios; normalización de modelos a GLB; atribución automática.
- **Aceptación:** 10 equipos cargados por URL con medidas verificadas; un asset sin licencia no se puede registrar.

### W20 — Levantamiento
- **Leer:** `docs/PLAN.md` A7.
- **Hacer:** operaciones de levantamiento en `ops-schema` y `plan-core`; vista con planta y panel de cortes; perfil base generado; interpretación de perfiles dibujados; fuente por parámetro; lista de pendientes; agente `arquiagent-levantamiento`.
- **Aceptación:** con un corte y tres frases, el levantamiento queda completo o con provisionales marcados.

### W21 — Importación de DXF con agente
- **Leer:** `docs/PLAN.md` A6.
- **Hacer:** detección geométrica de muros, puertas y cotas; agente `arquiagent-cad`; propuesta de importación aceptable por partes.
- **Aceptación:** en 3 plantas de prueba, al menos 80% de los muros detectados correctamente.

---

## Hito 3 — Maqueta

### W22 — Generador de maqueta
- **Leer:** `docs/PLAN.md` A9; informe de W04.
- **Hacer:** `services/model-worker`: generador determinista a Sculta-Pipe, `scene doc`, `scene.glb` y `scene_full.glb`, previsualización, validación de medidas y colisiones.
- **Aceptación:** una cocina de prueba se genera en menos de 60 s; medidas iguales al plano con tolerancia de 1 mm.

### W23 — Agente de maqueta y ambientación
- **Leer:** `docs/PLAN.md` A9 y A13.
- **Hacer:** agente `arquiagent-maqueta` con el MCP de Sculta: equipos sin modelo, materiales por superficie, relleno sin colisiones, marca `provisional` en todo lo generado. Casos de prueba en `evals/`.
- **Aceptación:** ningún objeto atraviesa otro; todo lo agregado por la IA queda marcado.

### W24 — Visor 3D y edición
- **Leer:** `docs/PLAN.md` A10.
- **Hacer:** visor con react-three-fiber, navegación táctil, selección, modo "Anotar" con mapa de objetos por píxel, operaciones de escena, derivación al plano cuando se pide mover un muro, cámaras guardadas, aprobación de la maqueta.
- **Aceptación:** 5 cambios hechos solo con lápiz y voz; prueba con el arquitecto.

### W25 — Agente de control de calidad
- **Leer:** `docs/PLAN.md` A13.
- **Hacer:** agente `arquiagent-qa` que genera un informe antes de cada aprobación: pendientes, provisionales, incoherencias y derivados obsoletos.
- **Aceptación:** detecta los 10 errores sembrados en un proyecto de prueba.

---

## Hito 4 — Render

### W26 — Imagen del worker de render
- **Leer:** `docs/RENDER_GPU.md`; informe de W05.
- **Hacer:** `services/render-worker`: Dockerfile, `handler.py`, `build_scene.py` con materiales PBR, HDRI, cámaras y las tres calidades; limpieza al terminar; prueba local con CPU.
- **Aceptación:** misma escena, mismo resultado en local y en Runpod.

### W27 — Cola de render, lotes y topes
- **Leer:** `docs/RENDER_GPU.md`; `docs/PLAN.md` A11 y A14.
- **Hacer:** estimación, cola, lote programado con el cron de Raven, render urgente con confirmación, idempotencia, descarte de obsoletos, topes, llamada de retorno firmada, costo real en `cost_ledger`, agente `arquiagent-render`, supervisión con Raven-Oncall.
- **Aceptación:** lote de 4 imágenes de punta a punta; repetir el lote no vuelve a pagar; superar el tope lo detiene.

### W28 — Panel de renders y costos
- **Leer:** `docs/PLAN.md` A16.
- **Hacer:** `/admin/renders` y `/admin/costos`; galería de renders por proyecto en el iPad; avisos por correo.
- **Aceptación:** el panel de costos cuadra con las filas de `cost_ledger`.

---

## Paquetes agregados 2026-12-10

### W29 — Zona de entrenamiento (prioridad alta, antes de W12)
- **Leer:** `docs/PLAN.md` A18; `docs/mapa-mental.html`.
- **Depende de:** W09, W11.
- **Hacer:** ruta `/entrenamiento` con rol `trainer` por enlace de invitación; lienzo de práctica con tinta; captura del significado por texto, voz (Deepgram) y escritura; categorías y ejercicios guiados; diccionario; reglas del oficio; panel de avance; tablas `training_example`, `glossary_term`, `domain_rule`.
- **Aceptación:** la de A18. Exportar los ejemplos al formato del banco de pruebas de W03.

### W30 — Assets 3D y scraping de texturas
- **Leer:** `docs/PLAN.md` A8 y A18.
- **Depende de:** W07, W29.
- **Hacer:** subida de modelos 3D con ficha y normalización a GLB; lista de búsqueda de texturas y componentes; scraping con Firecrawl + Poly Haven/ambientCG; cola de aprobación con licencia obligatoria.
- **Aceptación:** 12 equipos 3D y 20 texturas aprobadas con licencia registrada.

### W31 — Importación de PDF detallado
- **Leer:** `docs/PLAN.md` (etapa 1).
- **Depende de:** W10, W15.
- **Hacer:** extraer de un PDF vectorial líneas, textos y cotas con pdfplumber, en un subproceso con tiempo y memoria limitados (D30, D35); deducir la escala desde las cotas; proponer muros, vanos y recintos (recintos como sugerencia aparte, D33); para PDF escaneado, fondo rasterizado con pypdfium2 + calibración.
- **Aceptación:** PDF sintéticos de verdad conocida (D32). La meta de al menos 80% de los muros propuestos correctamente se mide con el primer proyecto real del arquitecto y no bloquea el merge.
