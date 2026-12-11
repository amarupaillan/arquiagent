# Spike S2 — Tinta en el iPad

Prueba técnica desechable (W02, ver `docs/ROADMAP.md` y `docs/PLAN.md` A4). Pregunta: ¿un lienzo en Safari del iPad da una latencia de Pencil aceptable, con rechazo de palma y zoom con dos dedos?

- Guía de prueba para el arquitecto (10 pasos): [GUIA_PRUEBA.md](GUIA_PRUEBA.md)
- Informe, criterios y decisión pendiente Safari / app nativa: [INFORME.md](INFORME.md)

## Qué contiene

- Plano de prueba en SVG (`components/PlanSvg.tsx`, datos en `lib/plan.ts`), en milímetros.
- Lienzo de tinta en `<canvas>` (`components/InkCanvas.tsx`) con Pointer Events:
  - `pen` dibuja; `touch` navega (un dedo desplaza, dos dedos hacen zoom); `mouse` dibuja solo para pruebas en escritorio.
  - Un toque con el lápiz en curso o justo después desactiva el toque (rechazo de palma, heurística).
  - `getCoalescedEvents()` con fallback al evento único si no existe o devuelve vacío; `getPredictedEvents()` solo para vista previa, nunca se guarda.
  - Cancelación (`pointercancel`, pérdida de captura): descarta el trazo en curso.
  - Deshacer (botón o Ctrl/Cmd+Z).
- Plano y tinta comparten una sola matriz de vista (`lib/view.ts`): el `<g>` del SVG y la matriz del canvas se escriben en el mismo frame.
- HUD con métricas **automatizadas** (FPS, puntos por trazo, muestras coalescidas, fallbacks, toques ignorados, cancelados, coste de dibujo, evento a pintado). No son mediciones del Pencil.

## Comandos

Desde la raíz del repo, con Node 22.24.0 y pnpm 12.29.0 (ver `.nvmrc` y `versions.lock.md`):

```bash
pnpm install --frozen-lockfile
pnpm --filter @arquiagent/spike-s2-ink test
pnpm --filter @arquiagent/spike-s2-ink typecheck
pnpm --filter @arquiagent/spike-s2-ink lint
pnpm --filter @arquiagent/spike-s2-ink build
pnpm --filter @arquiagent/spike-s2-ink dev   # http://localhost:3000
```

Para probar en el iPad en la misma red, el arquitecto usa la vista previa (ver PR) o `next dev --hostname 0.0.0.0` en un equipo del mismo Wi-Fi.

## Estructura

```
spikes/s2-ink/
├── app/           # Next.js App Router: layout, página, estilos
├── components/    # PlanSvg (plano), InkCanvas (tinta, puntero, HUD)
├── lib/           # lógica pura: view, pointer, strokes, metrics, plan
└── tests/         # Vitest sobre lib/ (sin DOM)
```

## Descartable

Es código de prueba. No se reutiliza en `apps/web` sin pasar por W12 (lienzo del iPad) y una nueva decisión en `docs/DECISIONS.md`.

Dependencia externa: `perfect-freehand` 1.2.3 (MIT), fijada en `versions.lock.md`.
