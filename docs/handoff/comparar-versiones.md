# Traspaso: comparar-versiones

Rama `comparar-versiones`, desde `main` (`16c03b5`). Encargo con criterios: `docs/partes/comparar-versiones.md`.

## Objetivo

Elegir dos versiones guardadas de un plano y ver qué cambió, en el plano, en la maqueta y en palabras simples, con un PDF para el cliente.

## Pedidos de Amaru

Llegaron por el hilo coordinador de T3 Code, no escritos por Amaru en este hilo:

> "comparar versiones: qué cambió entre la propuesta 1 y la 2, para mostrársela al cliente"

> (detalle del coordinador) "elegir dos versiones de un plano y ver lado a lado (o superpuestas) el plano 2D y la maqueta, con lo agregado, quitado, movido y cambiado de material resaltado, y un resumen en palabras simples de los cambios; exportable a PDF para el cliente. Usa el sistema de versiones que ya existe."

> (reglas) "trabaja en tu rama, commitea, no hagas push ni merge a main, no apliques migraciones."

> (después) "Amaru decidió mover el trabajo a Claude Code Cloud y pidió conservar ramas y cambios pendientes, sin merges." Push solo de esta rama, sin PR.

## Hecho

- `packages/plan-core/src/compare.ts`: qué cambió entre dos planos, en palabras.
- `packages/scene-view/src/viewer.ts`: `highlight` (pinta piezas) y `follow`/`stance` (dos maquetas con la misma cámara).
- `apps/web/lib/compare/` y `apps/web/components/compare/`: comparación, marcas numeradas y pantalla en `/planos/<id>/comparar`.
- `apps/web/app/api/planos/[id]/comparar/route.ts` y `services/cad-worker/src/cad_worker/compare_sheet.py`: el PDF.
- Entradas: botón en el historial de la mesa y enlace en Entregas.
- El navegador recuerda las terminaciones de cada versión (`recordScene` en `components/scene/finishes.ts`).

## Falta

La lista al día está al final de este archivo, en "Estado".

## Decisiones

- Sin migraciones: compara filas de `revision` y no guarda nada nuevo en la base.
- Los materiales no están en la base (P8 en `docs/pendientes/decisiones-2d-3d.md`). Se comparan solo si este navegador tiene los de las dos versiones; si no, la pantalla y el PDF lo dicen.
- El plano del PDF se lee en el servidor; del navegador vienen solo terminaciones y fotos, revisadas y con tope.
- El PDF se dibuja directo, sin pasar por DXF: no es un plano para construir, y lo dice en cada hoja.
- Ver: cualquier miembro. Bajar el PDF: `architect` y `admin`.

## Cómo probar

```bash
pnpm install --frozen-lockfile
uv sync --all-packages --frozen
cd apps/web && pnpm demo:seed && pnpm demo   # http://127.0.0.1:3461, sin cuenta ni base
```

Abrir un plano de ejemplo, cambiar algo, aceptar, y en Historial tocar "Comparar versiones".

Pruebas: `npx vitest run tests/compare` en `apps/web`, `npx vitest run tests/compare.test.ts` en `packages/plan-core`, y `uv run pytest services/cad-worker/tests/test_compare_sheet.py`.

## Estado

Punto intermedio (2026-12-23). Pasan las pruebas nuevas: 18 en `plan-core`, 27 en la app y 10 del PDF. Falta:

- Abrir la pantalla en un navegador de verdad: todavía no se ha visto.
- Mirar el PDF con un plano de ejemplo.
- Correr todas las pruebas, tipos y lint del repo.
- Revisión independiente.
