# Capturas de la app

Sacadas de `apps/levanta` en un navegador (Chrome, 390 × 844; `-chico` es 360 × 640; `-letra-grande`, letra a 1,9 veces), con la cocina de ejemplo. El nombre es el mismo de `../pantallas/` cuando existe allá. **No son de un teléfono**: ahí la cámara, los sensores y la voz son de verdad, y nada de eso se ve acá.

## Diferencias con el diseño

- **`05-forma-dudosa` es nueva.** Muestra los avisos del motor sobre la forma y pide confirmarla antes de hablar de tamaños. Usa el cartel que ya existía; sus textos (`forma…`) están en `OTHER`, en `src/texts.ts`.
- **`05-tamano-no-calza` sin botón amarillo.** El motor ya no acusa a una medida cuando hay solo dos: las dos van con borde.
- **Tamaño provisional:** no pasa a plano en ArquiAgent. Ningún texto lo prometía; no hubo que cambiar ninguno.
- **Las fotos de ejemplo** son dibujos más simples que los del diseño.
- **Letra grande:** los títulos crecen hasta 1,4 veces y las explicaciones hasta 2,5, para que una palabra larga no se parta.
- **`06-medida-elegir`** trae además la lista con los nombres, para no tener que apuntar en el dibujo.
- **Salidas al Mapa:** esa pantalla no es de esta parte. «Seguir» vuelve al inicio.
- **Inicio** es una versión corta: sin proyectos, ajustes, cambiar el nombre ni borrar una pieza. Las piezas se llaman «Pieza 1», «Pieza 2»…
