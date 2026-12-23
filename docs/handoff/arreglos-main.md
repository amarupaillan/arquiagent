# Traspaso: `arreglos-main`

Parte de `main` (16c03b5). Deja en verde lo que estaba en rojo. No trae funciones nuevas ni migraciones.

## Hecho

- **Pedir otro cambio ahora guarda la propuesta anterior (D53).** La causa: al leer un croquis, la app agrega sola la pregunta «¿hacia dónde abre la puerta?» (`doorDoubts`). Con una pregunta abierta, todo lo que se escribía viajaba como respuesta y no guardaba nada. Pasaba en casi todo croquis con puerta.
  - `startsNew` (`components/plan/answers.ts`) y `ordersNew` (`lib/understand/new-order.ts`) separan el pedido nuevo de la respuesta. Es nuevo si parte con un verbo de pedir y dice sobre qué («corre el lavavajillas», «falta una ventana»), o si hay una pieza elegida y dice qué hacerle («bótala»). «Es una puerta corredera» o «correcto, llega a la esquina» siguen siendo respuestas.
  - Si las reglas contestan un pedido nuevo con una pregunta («¿Cuál de ellas?»), lo anterior también queda guardado y la pantalla sigue desde ahí. Un «sí» contesta esa pregunta, no la del croquis.
- **Las 5 pruebas de gasto** ya no dependen de la fecha. Es el mismo cambio de `render-modal-realista`.
- **La prueba del ducto que sube** se salta si no está Sculta. El aviso lo escribe `tests/engine/samples.ts`.

## Falta

- Correr las pruebas de navegador contra Supabase local: aquí no hay Docker. Las corre GitHub en un PR.
- La revisión de seguridad de GitHub sigue en rojo. No se tocó.

## Decisiones

- Las dos pruebas de `e2e/sketch.spec.ts` estaban bien; no se cambiaron.
- Ante la duda, la frase es una respuesta. «Pon la puerta al medio» nombra la pieza y manda: cuenta como pedido nuevo aunque conteste una pregunta. No se pierde nada, porque Deshacer vuelve atrás.
- Un pedido que no se puede hacer no guarda nada.
- Una foto enviada con una pregunta abierta sigue contando como respuesta. Ya era así.

## Cómo probar

`pnpm --filter @arquiagent/web test`. Lo de D53 está en `tests/keep-previous.test.ts` y `tests/answers.test.ts`: las del pedido nuevo fallan con el código de `main`.

En la app: pase un croquis con una puerta, no toque «Está bien» y escriba «corre la puerta 50 cm a la derecha». En el historial aparece el croquis como versión guardada.

## Últimos resultados (2026-12-23)

Tipos, lint, prettier y pruebas de los ocho paquetes: bien. Web 2078, plan-core 448, scene-core 482 (40 saltadas sin Sculta). Los dos recorridos de `sketch.spec.ts` se repitieron en el navegador en modo demostración, con la IA de mentira de `e2e/bin`: dan las versiones que piden las pruebas. Una revisión independiente encontró tres fallas al separar pedidos de respuestas; están corregidas y con prueba.
