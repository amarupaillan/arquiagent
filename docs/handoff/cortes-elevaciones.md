# Traspaso: `cortes-elevaciones`

Actualizado: 2026-12-23. Encargo completo en `docs/partes/cortes-elevaciones.md`.

## Objetivo

Sacar de la maqueta las láminas de una cocina: la elevación de cada muro, cortes por una línea dibujada en el plano y planos de fabricación de los muebles propios, en pantalla, PDF y DXF.

## Pedidos de Amaru

Llegaron por medio de T3 Code, no escritos por Amaru en este hilo:

> Amaru (dueño) aprobó (23:48 Chile) "cortes y elevaciones de cada muro, y planos de fabricación de los componentes propios".

> Amaru decidió mover el trabajo a Claude Code Cloud y pidió conservar ramas y cambios pendientes, sin merges.

Reglas del encargo: trabajar en esta rama, commitear, no hacer merge a `main` ni abrir PR, no aplicar migraciones, evitar builds pesados en paralelo. El push de esta rama se autorizó con el segundo mensaje.

## Hecho

- `packages/scene-core/src/drawings/`: líneas a la vista y zonas cortadas (`project.ts`), elevaciones y cortes (`walls.ts`), cotas y niveles (`notes.ts`), piezas (`component.ts`), fabricación (`fabrication.ts`) y armado de la hoja (`pages.ts`). Se importa como `@arquiagent/scene-core/drawings`.
- `services/cad-worker/src/cad_worker/views_sheet.py`: escribe esas hojas como DXF y PDF, y compara el archivo con lo pedido antes de entregarlo.
- `plan_sheet.py`: se separaron la regla gráfica, el PDF de varias páginas y la entrada, para compartirlos.
- Pantalla `/planos/<id>/laminas` (Elevaciones, Cortes, Fabricación), con enlace «Láminas» desde la mesa, y ruta `/api/planos/<id>/laminas` para el PDF y el DXF. Los permisos son los de la ruta del plano: comparten `lib/plans/saved-version.ts`.
- Pruebas: `packages/scene-core/tests/drawings`, `services/cad-worker/tests/test_views_sheet.py`, `apps/web/tests/drawing-pages.test.ts` y `export-access.test.ts`.
- Se miraron las láminas de la cocina en L en PDF y la pantalla en modo demostración, incluida una línea de corte dibujada con el mouse.
- Revisión independiente (D52), solo lectura: 9 hallazgos, todos corregidos y con prueba. Los más graves eran medidas supuestas que salían sin ≈ y equipos sin cota junto a un pilar embutido. Una segunda revisión (2026-12-23, en Claude Code Cloud) miró los arreglos y encontró tres cosas, corregidas y con prueba: un corte en un plano de 150 equipos demoraba 35 s y ahora unos 5; la altura supuesta de una repisa salía sin ≈; y una sola pieza con una medida imposible dejaba sin PDF a todas.
- Comprobado con el casino con isla (`casino-isla.json`, de `revision-normas`): 4 elevaciones, el corte por la isla y el mesón, en PDF y en DXF sin errores de `ezdxf`.

## Falta

- Con más de 100 equipos el corte todavía se nota: se calcula en la pantalla, y podría ir en un *worker*.
- Conectar las partes editables de `maqueta-edicion-libre` en `componentOf`. Hasta entonces ninguna lámina de fabricación sirve para fabricar.
- Probarlo en el iPad de verdad, con dedo y lápiz, y abrir un DXF en un programa CAD.
- Aparte de esta rama: `apps/web/tests/costs-shared.test.ts` usa la fecha fija 2026-12-22 y 5 de sus pruebas fallan desde el día siguiente. No se tocó aquí.
- Decidir si los cortes se guardan en el plano. Hoy quedan en cada equipo.

## Decisiones

- En una elevación los equipos se miran desde adelante y el edificio se corta al pie del muro. Así, con cielo inclinado, el alto dibujado es el mismo de la cota.
- Lo que nadie dijo va con ≈. La lámina de fabricación dice «NO FABRICAR TODAVÍA» y qué falta: hoy las medidas de las piezas son las del dibujo de la maqueta, no de taller.
- Propio es un mesón, mesa, repisa o estantería sin `catalog_id` y que no sea existente ni por demoler.
- La línea del corte no se guarda en el plano: cambiaría el contrato y necesitaría otra parte.
- El esquema de partes de `maqueta-edicion-libre` no está en `main`. Se conecta en `componentOf` (`component.ts`).

## Cómo probar

Con `pnpm install --frozen-lockfile` y `uv sync --frozen --all-packages`:

- `cd packages/scene-core && npx vitest run tests/drawings`
- `cd services/cad-worker && ../../.venv/bin/python -m pytest tests/test_views_sheet.py`
- `cd apps/web && npx vitest run tests/drawing-pages.test.ts tests/export-access.test.ts`
- En pantalla: `pnpm --filter @arquiagent/web demo:seed`, después `pnpm --filter @arquiagent/web demo`, abrir `http://localhost:3461/planos`, entrar a «PRUEBA Cocina en L» y tocar **Láminas**. Para ver Fabricación, agregar un mesón o una repisa.
