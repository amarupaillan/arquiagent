# Encargo: Levanta y 3D del fabricante

- **Chat:** "Levanta v2 cloud integration" → **Levanta y 3D**. Ramas `convertir-3d` y `levanta-v2-integracion`.
- **Meta de Amaru para Levanta (23 dic):** pasar con cualquier celular y que reconozca los equipos (cuál exacto, de qué año), arme la maqueta del lugar y compare su plano con el plano real para dejar uno completo. La va a usar también en otros proyectos suyos.

## Contexto que necesitas

- Quedaste cortado a las 15:05 a medio trabajo. Tus traspasos: `docs/handoff/convertir-3d.md` y `docs/handoff/levanta-v2.md`.
- **El catálogo pasa al chat Catálogo.** Sube lo que tengas sin guardar a `scraper-catalogos` y no sigas ahí.
- El respaldo de la base (`respaldo-base`) ya está probado y va con la primera unión.
- El cambio a la base de Levanta usa el número `20261222160000`, el mismo de cotización.

## Tus carpetas

`packages/model-convert/**`, `apps/levanta/**`, `services/model-worker/**`, `packages/scan-*`, `packages/scale-engine/**`.

## Pasos

1. Sube lo que tengas sin guardar y dilo en `avisos.md` para el chat Catálogo.
2. **`convertir-3d` al día:** une `origin/claude/nifty-sagan-v4eh6o`, resuelve el choque de la ficha del producto, corre las pruebas y avisa el commit. Es la primera de la segunda tanda.
3. **Levanta, L0:** cambia el número del cambio a la base por uno posterior a `20261223120000`. Une la integración en `levanta-v2-integracion` (choca en 8 archivos), corre las pruebas y avisa.
4. **Levanta, L1:** escribe en `docs/levanta-v2/prueba-real.md` lo que hace falta para el primer recorrido con un celular de verdad: qué instala Amaru, qué graba y qué debería salir.

## No toques

No apliques el cambio a la base. No mandes fotos a la IA sin que Amaru lo apruebe.

## Terminado cuando

`convertir-3d` y `levanta-v2-integracion` unen sin choques con la integración, con pruebas en verde, y existe la guía de la prueba real.
