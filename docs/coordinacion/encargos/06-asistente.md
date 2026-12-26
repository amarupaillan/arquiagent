# Encargo: Asistente

- **Chat:** "ArquiAgent mesa F nocturno" → **Asistente**. Rama `claude/blissful-mayer-xtxlrn`.
- **Meta de Amaru (23 dic):** un modelo general que siempre lleva el contexto del plano y del objetivo, entiende hacia dónde va el papá y reparte el trabajo a modelos rápidos. "Lo importante es tener rapidez."

## Contexto que necesitas

- Tu traspaso y tu `apps/web/evals/resolver.ts`.
- Tu rama entra tercera en la segunda tanda. Hoy choca en 7 archivos con la integración: `properties.tsx`, `scene-pane.tsx`, `workspace.tsx`, `desk-scene.tsx`, `maqueta.tsx`, `render-talk.ts` y `modes.test.ts`.

## Tus carpetas

`apps/web/lib/understand/**`, la barra izquierda y, después de entrar a `main`, `packages/ai-adapter/**`.

## Pasos

1. **Al día.** Une `origin/claude/nifty-sagan-v4eh6o`, resuelve los choques, corre las pruebas y avisa el commit. Cuando el Integrador una una rama antes que la tuya, ponte al día de nuevo.
2. **Lista de frases.** 30 frases como las diría el papá, con lo que debería pasar en cada una: simples ("corre el mesón 20 cm"), con intención ("este lavavajillas no entra por la puerta, ¿qué hacemos?") y ambiguas. Que `resolver.ts` las corra y mida el tiempo de cada una.
3. **Diseño, sin construir todavía:** una página en `docs/partes/asistente-general.md` con qué va siempre de contexto, cómo se reparte entre reglas sin IA, modelo chico y modelo grande, y cuánto debería tardar cada camino. Metas propuestas: cambio simple en menos de 2 segundos, pedido con IA en menos de 6.

## No toques

No llames a la IA de verdad desde la nube. La medición se corre en el Mac de Amaru, con tope de llamadas.

## Terminado cuando

Tu rama une sin choques y está avisada, y la lista y el diseño están subidos.
