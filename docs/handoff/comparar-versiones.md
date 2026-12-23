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
- `packages/scene-view/src/viewer.ts`: `highlight` (pinta piezas), `echo` (dibuja tenue cómo estaba antes) y `follow`/`stance` (dos maquetas con la misma cámara).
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

Lo más rápido: abrir "PRUEBA Dos propuestas para comparar" y en Historial tocar "Comparar versiones". Para ver un cambio de material: elegir uno en la maqueta, aceptar un cambio del plano, elegir otro y comparar.

Pruebas: `npx vitest run tests/compare` en `apps/web`, `npx vitest run tests/compare.test.ts` en `packages/plan-core`, y `uv run pytest services/cad-worker/tests/test_compare_sheet.py`.

## Estado

Terminado en la rama (2026-12-23), sin PR ni merge.

- Visto en Chrome con el plano de ejemplo: lado a lado, encimadas, materiales, vertical de iPad y el PDF de 3 hojas.
- Revisión independiente hecha: 13 hallazgos, corregidos salvo el de los cielos (abajo).
- Pasan tipos, lint, formato, `plan-core`, `scene-core`, `scene-view`, `plan-contract` y `cad-worker` (30 pruebas de Python se saltan en este Mac).
- En la app pasan 2.059 pruebas y fallan 5, todas en `tests/costs-shared.test.ts`, que esta rama no toca: fija el 22-12-2026 como hoy, pero cada gasto se anota con la hora real. Falla en cualquier rama desde el 23-12.

Falta:

- Probar en un iPad de verdad: el PDF en otra pestaña y compartirlo.
- Correr semgrep (no está en el Mac) y las pruebas E2E: quedan para CI.
- Que un cambio de material se vea en otro equipo y cree una versión: depende de P8.
- Un cambio de cielo sale en la lista, pero sin número en el plano ni en la maqueta: taparía lo demás.
