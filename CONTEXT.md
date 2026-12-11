# ArquiAgent — Contexto del proyecto

> Fuente de verdad del dominio. Todo agente (humano, Claude Code, Raven-Code, etc.) lee este archivo antes de trabajar.
> Última actualización: 2026-12-11. Nombre anterior del proyecto: "Agentline by Techline" (ya no se usa).

> **LEE ESTO PRIMERO: el plan grande está en pausa (2026-12-11).** Manda la decisión **D50, "Versión simple primero"** (`docs/DECISIONS.md`).
> - **Qué se construye ahora:** una sola app. El arquitecto sube la foto de un croquis y la explica; la IA propone el plano y pregunta; él corrige con palabras; se exporta DXF y PDF. Ya funciona en el Mac del dueño; la prueba con croquis reales se hace usándola (D51). Detalle en `docs/PRODUCTO.md`; en qué va, en `docs/ESTADO.md`.
> - **En pausa, sin borrar código:** Raven, `arquiagent-mcp`, `raven-bridge`, zona de entrenamiento, lienzo propio con lápiz, catálogo con scraping, levantamiento, lotes de GPU y panel de costos.
> - **Cómo se trabaja:** un solo hilo, una rama y un PR a la vez. Sin agentes en paralelo, salvo que el dueño lo pida. Si otra rama está activa, no empieces una nueva: pregunta. Con la fábrica de desarrollo en nivel 1 (D52): una sesión escribe y otra revisa.
>
> Las reglas del dominio de más abajo siguen vigentes. El resto del documento describe la visión completa, no el trabajo actual.

## Qué es

ArquiAgent es la plataforma interna de **Techline** para diseñar cocinas industriales (proyectos gastronómicos) de punta a punta:

1. Se parte de un **plano base**: en blanco, una imagen o PDF de fondo, o un DXF/DWG importado.
2. El arquitecto (el padre del dueño, usuario principal) **raya con Apple Pencil en un iPad** o **habla**: "bota esta pared", "agrega un muro acá", "acá va una cenefa".
3. Una **IA mini interpreta** cada trazo o frase y propone **componentes CAD** reales (muros, vanos, cotas, cenefas, equipos) sobre el plano. El arquitecto acepta, corrige o deshace. Ida y vuelta ("pallotear") hasta que el plano queda listo.
4. Con el plano listo se hace el **plano de levantamiento**: el arquitecto dibuja perfiles y cortes (techo, pendientes, alturas, ductos) y marca equipos y requerimientos. La IA los convierte en parámetros 3D.
5. Un **scraper (Firecrawl)** y bibliotecas abiertas traen lo que falta: texturas, modelos 3D de equipos, plantas, sillas y fichas técnicas.
6. Se genera la **maqueta 3D** automáticamente. La IA completa todo lo que no viene en el plano (mobiliario, decoración, materiales). El arquitecto la revisa con el mismo ciclo: raya o habla sobre la vista 3D, la IA propone el cambio y él acepta.
7. Botón **Render**: la escena aprobada entra a una cola y se renderiza con Blender Cycles en una **GPU arrendada en la nube**, en lote programado (por defecto martes 00:00, hora de Chile) para gastar lo menos posible.
8. Después vienen la entrega al cliente (PDF, planos, renders, fichas, cotización en CLP + IVA). Esto es posterior al MVP.

## Usuarios

| Rol | Quién | Dispositivo | Qué hace |
|---|---|---|---|
| Arquitecto | Padre del dueño | iPad + Apple Pencil (Safari) | Raya, habla, acepta propuestas, aprueba revisiones |
| Operador / dueño | Dueño de Techline | PC | Carga planos, configura catálogo, lanza renders, revisa costos |
| Agentes IA | Raven + modelos | Servidor | Proponen; nunca aprueban ni publican solos |

Piloto: 1 a 3 usuarios internos.

## Glosario

- **Plano base**: DXF/DWG de partida que entrega el cliente o Techline. No se modifica: cada cambio crea una revisión.
- **Revisión (Revision)**: estado inmutable y versionado del plano, del levantamiento o de la escena 3D. Todo (render, ficha, cotización) apunta a una revisión.
- **Entidad**: elemento semántico del plano con **ID estable** (muro, vano, cenefa, cota, equipo). Vive en nuestro modelo (`plan-core`), que es la fuente de verdad; el DXF se deriva de él.
- **Trazo (Stroke)**: tinta del Pencil (puntos, presión, tiempo). Siempre se guarda el original.
- **Intención (Intent)**: lo que el arquitecto quiso decir. Se arma con un trazo, una nota manuscrita y/o una frase hablada.
- **Propuesta (Proposal)**: lista de **operaciones estructuradas** que la IA devuelve para una intención. Se muestra como superposición fantasma y no toca el plano hasta que se acepta.
- **Operación (Op)**: cambio atómico validable, por ejemplo `wall.add`, `wall.delete`, `opening.add`, `soffit.add` (cenefa), `dim.set`, `equipment.place`, `scene.move`.
- **Vocabulario de símbolos**: conjunto cerrado de gestos acordado con el arquitecto (ver `docs/PRODUCT.md`).
- **Levantamiento (Survey)**: capa de cortes, perfiles y parámetros verticales (altura de cielo, tipo de techo, pendientes, ductos) más los requerimientos de equipos.
- **Maqueta (Scene)**: escena 3D generada desde plano + levantamiento + catálogo. Formato de intercambio: GLB.
- **Asset**: textura, modelo 3D o ficha traídos de una fuente. Siempre guarda la fuente, la licencia y la fecha.
- **Provisional**: dato o asset inventado o sin confirmar. Se marca visualmente y bloquea la entrega final.
- **Lote de render (Render batch)**: conjunto de trabajos de render que se ejecutan juntos en una GPU arrendada.
- **Pallotear**: ciclo corto de proponer, revisar y corregir entre el arquitecto y la IA. Aplica en 2D y en 3D.

## Componentes externos elegidos

| Pieza | Proyecto | Licencia | Rol en ArquiAgent |
|---|---|---|---|
| Motor CAD | [CADCraft](https://github.com/storytold/cadcraft) (Rust) | MIT / Apache-2.0 | Sin interfaz (`cadcraft-cli`): importa DXF/DWG de terceros y exporta nuestro modelo a DXF, DWG y PDF |
| Modelado 3D para agentes | [Sculta](https://github.com/wrong-nebula/sculta) (Rust) | **GPL-3.0** | Genera la geometría de la maqueta (muros, techos, equipos a escala) con `Sculta-Pipe`, exporta GLB y hace previsualizaciones rápidas sin GPU |
| Render final | Blender (Cycles, sin interfaz) | GPL | Render fotorrealista en una GPU arrendada |
| Orquestación de agentes | [Raven](https://github.com/EverMind-AI/Raven) (Python) | Apache-2.0 | Harness multiagente: agentes de ArquiAgent, MCP, cron/Scheduler, memoria, UI web de tareas |
| Scraper | Firecrawl | SaaS | Fichas técnicas, medidas y fuentes de assets |
| Texturas / HDRI | Poly Haven, ambientCG | CC0 | Materiales y entornos sin scraping |
| GPU | Modal (principal) y Runpod Serverless (respaldo) (D45) | SaaS | Workers de Blender con cobro por segundo |

Detalle y riesgos de cada uno: `docs/ARCHITECTURE.md`.

## Reglas del dominio (no negociables)

1. **La IA propone; el humano aprueba.** Ningún agente aplica cambios al plano, aprueba revisiones, publica, envía cotizaciones ni gasta dinero sin confirmación humana. La única excepción es el lote de render ya aprobado, que tiene tope de costo.
2. **Nunca inventar datos técnicos.** Ficha, precio, stock o requisito de instalación sin fuente se marca `provisional`. La decoración inventada por la IA también se marca.
3. **Geometría, unidades y sumas se validan con código**, no con el modelo. Unidades internas: **milímetros**.
4. **Ambigüedad = pregunta.** Si falta escala, hay dos interpretaciones o una cota no cierra, el sistema pregunta en vez de adivinar.
5. **Todo es rastreable.** Cada render, ficha y cotización apunta a una revisión. Si la revisión cambia, los derivados quedan "pendientes de revisión".
6. **Licencias.** Ningún asset se usa en una entrega sin una licencia registrada que lo permita.
7. **Privacidad.** Los planos de clientes solo van a proveedores de IA comerciales que no entrenan con datos, y a GPU en *Secure Cloud*. Nada se publica sin autorización.

## Decisiones tomadas (entrevista 2026-12-09)

- Producto interno de Techline. Objetivo: MVP real, sin plazo fijo.
- Stack: Next.js (TypeScript) + Postgres + workers en Python y Rust. Nube gestionada.
- Proveedor de IA intercambiable mediante un adaptador.
- Login con email y contraseña. Interfaz neutra; la marca va después.
- Cotización en CLP + IVA 19%. Presupuesto de servicios: USD 50–300 al mes.
- Éxito del MVP: menos horas por proyecto y un DXF/PDF exportado correcto (validado con `ezdxf` y visores gratuitos).
- **Se parte de cero** (2026-12-10): Techline no usa AutoCAD y no hay planos, catálogo ni propuesta de referencia previos. Las capas, el catálogo y el formato de entrega se definen en ArquiAgent.

Pendientes y preguntas abiertas: `docs/DECISIONS.md`.

## Mapa de documentos

- `docs/PRODUCTO.md`: **la versión simple**, que es lo que se construye hoy. `docs/ESTADO.md`: en qué va. `docs/RIESGOS.md`: lo que se sabe y no se arregla hoy.
- `AGENTS.md`: reglas para agentes que programan en este repo.
- `docs/PLAN.md`: **plan maestro**, área por área.
- `docs/DATA_MODEL.md`: tablas, reglas de la base y almacenamiento.
- `docs/SETUP.md`: cuentas, claves y pasos de puesta en marcha.
- `raven/BRIEFS.md`: paquetes de trabajo W01–W28 para los agentes.
- `docs/PRODUCT.md`: flujos del arquitecto, fases y vocabulario de símbolos.
- `docs/ARCHITECTURE.md`: sistema, servicios, modelo de datos y el ciclo en tiempo real.
- `docs/RAVEN.md`: cómo se organiza el desarrollo y la operación sobre Raven.
- `docs/RENDER_GPU.md`: sistema de render en GPU en la nube (lotes, costos, proveedores).
- `docs/ROADMAP.md`: pruebas técnicas (spikes) y hitos con criterios de aceptación.
- `docs/DECISIONS.md`: registro de decisiones y preguntas abiertas.
- `docs/SECURITY.md`: plan de seguridad del piloto.
- `docs/LEARNINGS.md`: errores repetidos y reglas para evitarlos.
