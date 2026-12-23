# Traspaso: instalaciones y desniveles (parte E)

Rama `claude/gallant-johnson-5ts552`, desde `main` en `16c03b5`. Actualizado: 2026-12-23. Sin PR, sin unir y sin migraciones. Qué hace y cómo se usa: `docs/partes/instalaciones-y-desniveles.md`.

## Hecho

- `instalaciones-capas`: seis tipos de punto y la canaleta, en plano, maqueta, PDF y DXF; mostrar y esconder cada uno; lo que necesita cada equipo, con su valor y fuente; avisos de lo que falta; edición hablando y en Propiedades.
- `desniveles`: pisos a otra altura, rampas, gradas y caída a la canaleta, en plano, maqueta, PDF y DXF.
- Plano de ejemplo nuevo en la demostración: "PRUEBA Cocina con instalaciones y desniveles".
- Revisión independiente: 12 hallazgos. El de validación en Python queda en "Falta"; los demás se corrigieron, y los que cambian el plano o la lectura de frases tienen prueba (`plan-core/tests/installed-changes.test.ts` y `apps/web/tests/understand/works.test.ts`).

## Falta

1. **Cortes y elevaciones.** Viven en otra rama (`cortes-elevaciones`), que saca sus láminas de la misma maqueta (`planSolids`). Deberían heredar pisos y puntos, pero no se probó junto.
2. **Un solo dato para desagüe y ventilación.** `maqueta-edicion-libre` los tiene como partes del muro o equipo (`drain_1`, `vent_1`). Se propone que mande el punto de instalación y que la frase "ponle un desagüe" deje de crear la parte. Hay que hacerlo al unir.
3. **La IA no conoce las órdenes nuevas.** Las frases previstas se leen con reglas, gratis. Falta enseñárselas y medir, lo que cuesta llamadas pagadas.
4. **Probar en el iPad**, con lápiz y dedo.
5. **Un desnivel no sigue al muro que se corre:** se avisa y se arregla a mano.
6. **Python acepta dos cosas que TypeScript rechaza:** un punto de gas con forma de canaleta y un equipo con la misma necesidad repetida. La app valida en TypeScript.
7. **Detalle visual:** al borrar una canaleta con caída, la maqueta pinta de azul también el muro que llegaba hasta ese piso.

## Para quien integra (C)

Parte de `main` y no de la base 1, por encargo de Amaru. Un ensayo de unión con `integracion-nocturna` (`30eb275`), sin guardar nada, chocó en 29 archivos:

- **Dos agregados en el mismo lugar, van los dos lados:** `ops-schema` (`ops.ts`, `limits.ts`, `json-schema.ts`), `plan-contract/src/plan.ts`, `plan-core` (`apply.ts`, `doc.ts`, `undo.ts`, `index.ts`), `scene-core` (`materials.ts`, `patches.ts`, `types.ts`, `talk/picked.ts`) y `scene-view/src/viewer.ts`.
- **Generados:** los `schema/*.json` y `models.py`. No se resuelven a mano: se vuelven a generar.
- **Mirar con calma:** `properties.tsx`, `workspace.tsx` y `scene-core/src/solids.ts`. Allá `zones` es la terminación de una parte del piso y aquí `floor_levels` es su altura: son dos datos distintos, y un piso con desnivel tiene que recibir la terminación de su zona.
- **Letras de los ids:** aquí `p` y `f`; allá `z` y `l`. No chocan.
- **Con F:** `LayerToggle` (`components/plan/layers/toggle.tsx`) es una pieza sola: se puede mover a la barra izquierda tal cual.

## Decisiones

- El punto es el único dato. El equipo guarda lo que necesita; a qué está conectado se guarda en el punto.
- Lo que un equipo "suele necesitar" según su tipo es un supuesto, se muestra como tal y solo avisa cuando el plano ya tiene alguna instalación.
- Apagar una capa es solo de la pantalla: el PDF y el DXF salen con todo.
- Las marcas no salen en las fotos ni en el render.
- Las alturas de los desniveles se cuentan desde el piso del recinto.
- Al reemplazar un equipo se borran sus necesidades, porque la ficha era del anterior. Las conexiones quedan.

## Cómo probar

```bash
pnpm install --frozen-lockfile
pnpm --filter @arquiagent/web demo:seed
pnpm --filter @arquiagent/web demo
```

Abra el plano de ejemplo en `http://127.0.0.1:3461/planos` y pruebe: apagar "Agua fría", tocar la freidora y mirar Propiedades, decir "borra la canaleta" y "sube el piso 15 cm", y pasar a Maqueta.

## Últimos resultados (2026-12-23)

| Paquete | Pruebas |
|---|---|
| ops-schema, plan-contract, plan-core | 171, 12 y 519, todas bien |
| scene-core | 506 bien, 39 omitidas, 1 falla |
| scene-view, scene-render | 63 y 33 bien |
| web | 2111 bien, 1 omitida, 5 fallas |
| cad-worker | 190 bien, 30 omitidas |

Las 6 fallas también están en `main`: `costs-shared.test.ts` (5, dependen de la fecha) y `review.test.ts` (1, necesita Sculta instalado). Tipos, eslint, prettier, ruff y mypy sin observaciones. No se corrieron los recorridos de Playwright, `next build` ni semgrep. La pantalla se probó en la demostración con un navegador de verdad, plano y maqueta.
