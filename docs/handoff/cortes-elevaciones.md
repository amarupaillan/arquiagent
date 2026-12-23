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
- Se generó un PDF de 15 láminas con la cocina en L de ejemplo y se miraron tres: una elevación, un corte y un mesón.

## Falta

- Mirar las otras láminas después de los últimos arreglos de lectura.
- Pruebas de `drawings` y de `views_sheet`, y volver a correr las de `plan_sheet`, que cambió.
- Ruta para bajar los archivos, pantalla `/planos/<id>/laminas` y su enlace desde la mesa.
- Revisión independiente (D52) y actualizar `docs/ESTADO.md`.

## Decisiones

- Una elevación es un corte paralelo al muro, por delante de lo que se apoya en él.
- Lo que nadie dijo va con ≈. La lámina de fabricación dice «NO FABRICAR TODAVÍA» y qué falta: hoy las medidas de las piezas son las del dibujo de la maqueta, no de taller.
- Propio es un mesón, mesa, repisa o estantería sin `catalog_id` y que no sea existente ni por demoler.
- La línea del corte no se guarda en el plano: cambiaría el contrato y necesitaría otra parte.
- El esquema de partes de `maqueta-edicion-libre` no está en `main`. Se conecta en `componentOf` (`component.ts`).

## Cómo probar

Con `pnpm install --frozen-lockfile` y `uv sync --frozen --all-packages`:

- `cd packages/scene-core && npx tsc --noEmit && npx eslint src/drawings`
- `elevationPages(plan)`, `sectionPage(plan, { a, b })` y `fabricationPages(plan)` devuelven páginas. Con `{ format: "pdf", title: { company, name, version, date, status }, pages }` como JSON en la entrada, `.venv/bin/python -I -m cad_worker.views_sheet` devuelve el archivo por la salida.
