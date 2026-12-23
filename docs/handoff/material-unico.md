# Traspaso: `material-unico`

Fecha: 2026-12-23. Rama para **tomar lo que sirva**, no para unir entera sin mirar.

## Qué contiene

Sale de `integracion-nocturna` (30eb275). El commit 19db66e trae el contenido de `maqueta-edicion-libre` (49fa26a) con los cambios de abajo hechos encima. **Aunque su título dice "Merge", es un commit de un solo padre:** git no registra esa rama como unida. Conviene copiar los cambios por archivo, no unir la rama. `claude/nifty-sagan-v4eh6o` ya unió edición libre por su cuenta, así que esa parte está repetida: los choques comunes pueden estar resueltos de otra forma.

## Qué cambia

1. **Un solo material por pieza.** Se podía elegir como terminación (`plan.finishes`) o por partes (`component`), y uno tapaba al otro. Ahora manda el último que se eligió, y cada camino saca lo que el otro tenía en ese lugar. Deshacer devuelve los dos.
2. **Una sola lectura.** `sceneOf(plan).materials` trae también los materiales por partes. De ahí leen la maqueta, la cotización, las láminas de fabricación y la comparación.
3. **Comparar y cotizar dicen cómo está armada la pieza** ("3 niveles", "rejilla"). Otra forma de armarla pide un precio nuevo.
4. **Propiedades sin listas repetidas.** El material de la pieza y de cada tipo de parte va en Materiales. En Partes queda lo demás, y el material de una sola de varias iguales. Los muros siguen con sus capas en Partes.
5. **Voz.** "La repisa de arriba de cobre" ya no pinta todas, y "la repisa de abajo del mesón de cobre" ya no crea una zona en el piso. Las reglas la dejan pasar a la IA; sin IA, contesta que no entendió.
6. **Producto de marca.** Al cambiarlo por otro modelo se van las terminaciones de la pieza anterior. El servidor rechaza ponerle material a uno de marca.

## Archivos

- Nuevo: `packages/plan-core/src/dressed.ts` (la regla del punto 1).
- `packages/plan-core/src/`: `finishes.ts`, `resolve/component.ts`, `piece-form.ts`, `compare.ts`.
- `packages/scene-core/src/`: `plan-scene.ts` (`partFinishes`), `talk/order.ts` (`planOps`), `drawings/component.ts`.
- `apps/web/`: `lib/finishes/rules.ts`, `lib/quote/lines.ts`, `lib/library/locked.ts`, `lib/plans/commands.ts`, `components/plan/component-sheet.tsx`, `components/plan/workspace.tsx`.
- Pruebas nuevas: `packages/plan-core/tests/dressed.test.ts` y `apps/web/tests/integration.test.ts`. Cambiaron `tests/desk/finishes.test.ts`, `tests/plan-commands.test.ts` y `scene-core/tests/component/wall.test.ts`.
- `supabase/`: la migración de etiquetas quedó como `20261222161000`, porque `20261222160000` ya es de la cotización. **No se aplicó nada.** Revisar si la rama de integración usa otra fecha.

`claude/focused-ptolemy-vne4s9` también hace que la cotización lea el material por partes: elegir una de las dos.

## Pruebas

- Tipos y lint: los 8 paquetes, bien.
- Pruebas: bien en los 8 paquetes, menos una de `apps/web` (2512 pasan, 1 falla). `component-form.test.ts`, "cada casilla se marca y se desmarca", pasa el límite de 5 s con todo corriendo a la vez; sola pasa.
- Modelos de Python de `ops-schema`: 53 pasan.
- Navegador: se miró el plano y el panel de Propiedades de un mesón, con datos falsos.

## No se corrió

- `services/cad-worker` y `services/render-worker`, después de esta unión.
- Migraciones, `check-package.ts` y sus pruebas de base de datos (aquí no hay Postgres).
- Compilar `apps/web` para producción, semgrep, y mirar la maqueta y la voz con IA real.
- iPad.
- Revisión independiente.
