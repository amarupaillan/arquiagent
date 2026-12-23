# Traspaso: `lapiz-marcar-seleccion`

Actualizado: 2026-12-23. Parte de `main` en 16c03b5. Sin PR ni merge: eso lo decide Amaru.

## Objetivo

Rodear algo con el lápiz, en el plano o en la maqueta, para elegirlo y hablarle al asistente de eso.

## Pedidos citados de Amaru

- "rodear con lápiz para seleccionar en plano y maqueta y pasarlo al asistente; una versión anterior funcionaba mejor, revisa el historial."

## Qué se había echado a perder

Hasta `0a06de8` el lápiz siempre dibujaba. Desde `d0ec514` ("tomar y arrastrar"), con algo ya elegido, la pieza y sus manillas quedan encima de la tinta: un lazo que partía ahí se leía como arrastre y movía la pieza. Además, dos lazos seguidos se leían como "no entendí", un lazo con entrante elegía cosas que había dejado afuera, y en la maqueta nunca hubo lazo.

## Hecho

- Plano: una vuelta completa que parte de la pieza elegida o de una manilla ya no la mueve; elige lo que rodeó. Arrastrar sigue igual.
- Plano: dos o más lazos seguidos eligen todo junto. Se mide con el lazo de verdad, no con su contorno estirado.
- Maqueta: el lápiz rodea siempre. Con el botón Lápiz también rodea el mouse. El dedo sigue girando la vista.
- Maqueta: mandan las piezas sobre lo que tienen detrás; lo tapado por otra cosa no se elige. Un lazo chico sobre una pieza elige la pieza y avisa qué parte era.
- Lo rodeado queda destacado, citado en el chat y viaja con lo que se diga, por voz o escrito.
- Con varias elegidas, "bórralas", "córrelas 20 a la derecha" o "en acero inoxidable" es para todas. Si a una no le calza, no se hace a medias: lo lee la IA o se avisa.

## Falta

1. Probarlo en el iPad de verdad con el Apple Pencil. Aquí se probó con trazos inventados.
2. Decidir si en la maqueta el lápiz debe seguir pudiendo arrastrar una pieza cuando no da la vuelta completa. Hoy puede.
3. Unir con `maqueta-materiales-pisos`: las dos ramas cambian `viewer.ts`, `workspace.tsx` y `desk-scene.tsx`.

## Decisiones

- Donde el mismo movimiento también podría ser un arrastre se pide una vuelta clara. Donde el lápiz no sirve para otra cosa, basta con que casi se cierre.
- Un muro se elige solo si quedó casi entero adentro (85 %) y no había piezas. Las piezas, con 60 %.
- Un muro tiene dos caras: con muros en lo rodeado, el material hay que pedirlo tocando la cara.

## Cómo probar

```bash
pnpm install --frozen-lockfile
(cd packages/scene-view && pnpm test)
(cd apps/web && pnpm exec vitest run tests/ink tests/desk tests/understand)
```

A mano: abra un plano, toque una pieza y rodee otras dos partiendo desde ella. Pase a Maqueta, rodee dos equipos y diga "bórralas".

Últimos resultados: web 2041 pruebas en verde y 5 en rojo (`costs-shared.test.ts`, ya fallaban en `main`: dependen de la fecha de hoy); scene-view 68 en verde; scene-core 482 en verde y 1 en rojo (`review.test.ts`, ya fallaba en `main`: necesita Sculta); los demás paquetes, en verde. Tipos, lint y prettier en verde. El visor 3D se probó en Chromium con eventos de lápiz y de mouse. No se corrieron semgrep (la red de la nube bloquea `semgrep.dev`) ni los recorridos de Playwright (necesitan la base).
