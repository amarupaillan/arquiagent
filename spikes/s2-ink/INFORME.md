# Informe del Spike S2 — Tinta en el iPad

Estado: **implementación y verificación automatizada hechas; mediciones físicas en iPad pendientes.** Este informe no contiene mediciones del Pencil ni observaciones del arquitecto que no se hayan hecho.

Pregunta del spike (ROADMAP S2): ¿un lienzo en Next.js con Safari en el iPad da una latencia de Pencil aceptable, con rechazo de palma y zoom con dos dedos?

## 1. Qué se construyó

- Plano de prueba en SVG y lienzo de tinta en `<canvas>`, con **una sola matriz de vista** para ambos. Ver `lib/view.ts` y `components/PlanSvg.tsx`.
- Entrada con Pointer Events: `pen` dibuja, `touch` navega, `mouse` dibuja solo como ayuda en escritorio.
- Rechazo de palma por heurística: mientras el lápiz está en contacto, o durante 800 ms después de levantarlo, los toques se ignoran. No usa ninguna API de Apple.
- `getCoalescedEvents()` con fallback al evento único (si falta el método o devuelve `[]`); `getPredictedEvents()` solo para vista previa.
- Cancelación: `pointercancel` y pérdida de captura descartan el trazo en curso sin confirmarlo.
- Deshacer por botón o Ctrl/Cmd+Z. No hay rehacer.
- HUD con métricas automatizadas, etiquetadas como tales.

## 2. Verificación automatizada (ejecutada para este commit)

Entorno: Node 22.24.0, pnpm 12.29.0, en macOS (equipo de desarrollo, no iPad).

| Comprobación | Comando | Resultado |
|---|---|---|
| Tipos | `pnpm --filter @arquiagent/spike-s2-ink typecheck` | OK |
| Lint | `pnpm lint` (raíz, incluye el spike) | OK |
| Formato | `prettier --check .` (dentro de `pnpm lint`) | OK |
| Tests unitarios | `pnpm --filter @arquiagent/spike-s2-ink test` | 4 archivos, 33 tests, todos pasan |
| Build de producción | `pnpm --filter @arquiagent/spike-s2-ink build` | OK, ruta `/` estática |
| Servidor de producción | `next start` + `GET /` | HTTP 200; el HTML contiene el plano, el lienzo, "Deshacer" y el panel de métricas |
| CI remoto | GitHub Actions, run [48709973792](https://github.com/amarupaillan/arquiagent/actions/runs/48709973792) sobre el commit `acd52c2` | **Validado para `acd52c2`**: Node (lint, typecheck, test, build) pass; Python (ruff, mypy, pytest) pass. El estado del PR para el HEAD actual se consulta con `gh pr checks 4`; este informe no afirma el resultado de commits posteriores |

Lo que **no** se verificó:

- Comportamiento real de Pointer Events con Pencil, palma o gestos del sistema: solo hay pruebas unitarias sobre la lógica, no pruebas de navegador.
- Vista previa de Vercel: no se configuró ninguna cuenta. Ver "Vista previa" en el PR.

## 3. Mediciones automatizadas vs físicas

Las automatizadas corren en el navegador y miden el software. Las físicas necesitan el iPad y el Pencil. **No se mezclan.**

| Medición | Tipo | Cómo se obtiene | Estado |
|---|---|---|---|
| FPS del lienzo | Automatizada | Contador de frames `requestAnimationFrame` (HUD) | Pendiente en iPad |
| Puntos por trazo | Automatizada | Conteo de muestras guardadas por trazo (HUD) | Pendiente en iPad |
| Muestras coalescidas por trazo | Automatizada | `getCoalescedEvents()` (HUD) | Pendiente en iPad |
| Fallback a evento único | Automatizada | Conteo de llamadas sin lista coalescida (HUD) | Pendiente en iPad |
| Coste de dibujar (ms) | Automatizada | Tiempo de `draw()` (HUD) | Pendiente en iPad |
| Evento a llamada de dibujo (ms) | Automatizada | `timeStamp` del evento hasta la llamada de dibujo. **No es latencia física**: no incluye la presentación en pantalla ni el hardware | Pendiente en iPad |
| Latencia física trazo → tinta | **Física** | Observación o grabación en cámara lenta | Pendiente (iPad) |
| Desfase plano / tinta al navegar | **Física** | Observación con zoom y desplazamiento (pasos 2–4 de la guía) | Pendiente (iPad) |
| Rechazo de palma | **Física** | Paso 7 de la guía | Pendiente (iPad) |
| Cancelación de trazo | **Física** | Paso 9 de la guía | Pendiente (iPad) |
| Zoom accidental o trazos perdidos en 5 min | **Física** | Paso 10 de la guía | Pendiente (iPad) |

## 4. Criterios de aceptación

Fuentes: `docs/ROADMAP.md` (S2) y `docs/PLAN.md` A4.

| Criterio | Fuente | Umbral | Resultado |
|---|---|---|---|
| El arquitecto dibuja 5 minutos sin quejarse del lápiz | ROADMAP S2 | Sin queja en el paso 10 | Pendiente (iPad) |
| Latencia visual del trazo imperceptible | A4 | Umbral por definir con el arquitecto; no fijado en docs | Pendiente (iPad) |
| 5 minutos sin trazos perdidos ni zoom accidental | A4 | 0 trazos perdidos, 0 zooms accidentales | Pendiente (iPad) |
| Todos los botones miden al menos 44 px | A4 | ≥ 44 px | Automatizada: CSS fija `min-width` y `min-height` en 44 px en `app/globals.css`. Confirmación visual pendiente (iPad) |
| Rechazo de palma | A4 (lápiz, no tinta de palma) | Sin tinta de palma en el paso 7 | Pendiente (iPad) |

Umbral de latencia: A4 no lo fija. No se inventa aquí; el arquitecto lo define tras el paso 10.

## 5. Decisión pendiente: ¿Safari web alcanza o hace falta app nativa?

**Estado: pendiente. No está decidida.** Se decide con la prueba física en iPad (pasos 1–10). Este spike no la cierra.

Criterios para decidir (propuestos, a confirmar con el dueño):

- **Safari web alcanza** si, en el iPad real: el paso 5 se ve sin desfase apreciable; el paso 7 no muestra tinta de palma ni mueve el plano; el paso 10 no tiene trazos perdidos ni zooms accidentales; y el arquitecto da 4 o más en la escala de "papel".
- **Hace falta app nativa** si falla alguno de esos puntos de forma repetida y no se corrige con ajustes de la web (por ejemplo, retraso que no baja de lo aceptable aunque se optimice el dibujo).

Esto no cambia ninguna decisión de `docs/DECISIONS.md`. Si el resultado obliga a cambiar el dispositivo de D4 (iPad + Apple Pencil, Safari), debe registrarse como nueva entrada allí.

## 6. Observaciones del arquitecto

_Completar después de la prueba en iPad, con la guía `GUIA_PRUEBA.md`. Dejar en blanco lo no observado._

- Modelo de iPad y iPadOS:
- Pencil (generación o USB-C):
- Paso 2 (desplazar con un dedo):
- Paso 3 (zoom con dos dedos):
- Paso 5 (trazo recto, desfase):
- Paso 6 (curva lenta y zigzag):
- Paso 7 (palma):
- Paso 8 (deshacer):
- Paso 9 (interrupción por gesto del sistema):
- Paso 10 (5 minutos): trazos perdidos, zooms accidentales, escala 1–5, retraso percibido:
- Lo que más molestó:
- Recomendación (Safari web / nativa / no concluyente):

## 7. Limitaciones del spike

- El mouse dibuja solo para probar en escritorio. Ese resultado no dice nada del Pencil.
- La heurística de palma es una ventana de tiempo, no la de Apple. Puede fallar con palmas que caen antes del lápiz.
- Las métricas del HUD miden el navegador, no el hardware.
- El plano es sintético. No tiene relación con `plan-core` ni con el modelo de entidades.
- Solo hay un lienzo, sin IndexedDB, sin sincronización y sin modo sin conexión (eso es A4, no S2).
- Al cancelar un trazo, los puntos se descartan. No se conservan.
