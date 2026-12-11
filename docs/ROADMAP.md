# Roadmap

> **En pausa (2026-12-11).** Manda la decisión D50, "Versión simple primero" (`DECISIONS.md`). Estas etapas quedan como referencia; lo único activo es la prueba de croquis (S3), en la forma que define D50. No empieces nada de aquí sin que el dueño lo pida.

> El detalle de cada área está en `PLAN.md`. Los paquetes de trabajo W01–W28 están en `raven/BRIEFS.md`.

Sin plazo fijo. El orden importa: primero los spikes, que pueden cambiar la arquitectura.

## Etapa 0 — Spikes (validar lo riesgoso antes de construir)

Cada spike vive en `spikes/<id>/`, es desechable y termina con un registro en `DECISIONS.md`.

| ID | Pregunta | Pasa si… | Depende de |
|---|---|---|---|
| **S1** CADCraft sin interfaz | ¿CADCraft escribe nuestro plano a DXF, DWG y PDF, y lee DXF de terceros? | `ezdxf` relee lo escrito sin diferencias; informe de lo que se pierde al leer DXF públicos | — |
| **S2** Tinta en el iPad | ¿Un lienzo en Next.js con Safari en el iPad da una latencia de Pencil aceptable, con rechazo de palma y zoom con dos dedos? | El arquitecto dibuja 5 minutos sin quejarse del lápiz | iPad del arquitecto |
| **S3** Interpretación | ¿Un modelo mini acierta los gestos del vocabulario v0 con croquis reales del arquitecto? | ≥ 85% de propuestas aceptadas sin corrección en 30 croquis; p95 < 3 s; costo < USD 0,01 por intención | 30 croquis del arquitecto |
| **S4** Maqueta con Sculta | ¿Sculta genera una cocina (muros con vanos, cielo, cenefa, 4 equipos a escala) desde JSON? | GLB hermético, dimensiones exactas, abre en three.js y en Blender | — |
| **S5** Render en GPU | ¿Runpod Serverless con Blender renderiza el GLB de S4? | Imagen correcta; costo y tiempo medidos | Cuenta Runpod |
| **S6** Raven | ¿Raven corre un agente propio con un MCP y un cron de prueba de punta a punta? | El cron dispara el agente, que llama al MCP y deja un resultado visible | VPS |
| **S7** Firecrawl + assets | ¿Se obtiene la ficha (medidas) de 4 equipos de catálogo y texturas CC0 con licencia registrada? | 4/4 fichas con fuente; texturas con licencia | Clave de Firecrawl |

## Hito 1 — Plano (fase 1)

- Monorepo, Supabase, login con email y contraseña, proyectos y revisiones.
- Carga de DXF → cad-worker → entidades con ID estable → SVG en el iPad.
- Lienzo de tinta + voz → `/api/interpret` → propuesta fantasma → aceptar → nueva revisión.
- Vocabulario v0 completo, deshacer y historial de revisiones.
- Exportar DXF + validación con ezdxf.

**Acepta:** el arquitecto corrige un plano solo con Pencil y voz, y el DXF y el PDF exportados pasan la validación.

## Hito 2 — Levantamiento (fase 2)

- Vista de cortes y perfiles; operaciones de levantamiento.
- Agente `arquiagent-levantamiento` (Raven) + `arquiagent-assets` con Firecrawl.
- Catálogo mínimo de Techline cargado (horno, campana, mesón, refrigerador…).

**Acepta:** todos los parámetros 3D tienen fuente o están marcados como provisionales; cada equipo tiene ficha con fuente.

## Hito 3 — Maqueta (fase 3)

- Generador determinista → Sculta → GLB; agente `arquiagent-maqueta` para relleno y piezas faltantes.
- Visor 3D en el iPad; ciclo en 3D (raya o habla sobre la vista → operaciones de escena).
- Cámaras para el render.

**Acepta:** posición y escala de muros, vanos y equipos coinciden con el plano; lo inventado está marcado.

## Hito 4 — Render (fase 4)

- render-worker en Runpod; cola, lotes, Scheduler de Raven, Oncall, registro de costos y topes.

**Acepta:** el lote del martes renderiza todos los trabajos aprobados, respeta el tope y no paga dos veces la misma imagen.

## Hito 5 — Entrega (post MVP)

PDF de propuesta, cotización CLP + IVA, portal del cliente, retoque, CRM liviano.

## Métrica principal

Horas del arquitecto por proyecto (croquis → plano → maqueta → render) comparadas con el flujo actual. Medir el flujo actual en la Etapa 0.
