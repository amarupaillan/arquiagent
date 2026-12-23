# Capturas de la app

Sacadas de `apps/levanta` en un navegador (Chrome, 390 × 844; `-chico` es 360 × 640; `-letra-grande`, letra a 1,9 veces), con la cocina de ejemplo. El nombre es el mismo de `../pantallas/` cuando existe allá. **No son de un teléfono**: ahí la cámara, los sensores y la voz son de verdad, y nada de eso se ve acá.

## Diferencias con el diseño

- **`05-forma-dudosa` es nueva.** Muestra los avisos del motor sobre la forma y pide confirmarla antes de hablar de tamaños. Usa el cartel que ya existía; sus textos (`forma…`) están en `OTHER`, en `src/texts.ts`.
- **`05-tamano-no-calza` sin botón amarillo.** El motor ya no acusa a una medida cuando hay solo dos: las dos van con borde.
- **Tamaño provisional:** no pasa a plano en ArquiAgent. Ningún texto lo prometía; no hubo que cambiar ninguno.
- **Las fotos de ejemplo** son dibujos más simples que los del diseño.
- **Letra grande:** los títulos crecen hasta 1,4 veces y las explicaciones hasta 2,5, para que una palabra larga no se parta.
- **`06-medida-elegir`** trae además la lista con los nombres, para no tener que apuntar en el dibujo.
- **`07-cierre` es nueva.** «Seguir» no puede ir al Mapa, que no es de esta parte. En su lugar un cierre corto dice qué quedó guardado, con qué tamaño, si es provisional, y que ver el plano todavía no está conectado.
- **«Quitar una medida» es nuevo** (`05-tamano-quitar`). Está en el tamaño en uso y cuando dos medidas no calzan; por eso el dibujo es un poco más bajo que en el diseño.
- **Preguntas nuevas al escribir.** Sin un tamaño con qué comparar, la app pregunta si el muro más largo daría menos de 1 m o más de 20 m (`06-medida-escribir-rara`). Si la pieza no puede existir, no la acepta (`06-medida-escribir-imposible`). Una pieza guardada antes con un dato así abre sin tamaño y deja quitarlo (`05-tamano-sin-sentido`, sacada con una compilación aparte que partía con ese dato).
- **Un muro medido** va sin «≈» y con el número que se midió, también en la tabla (`05-tamano-muro-medido`).
- **«El muro más largo»** en vez de «El muro F» mientras el dibujo no tiene letras. Al elegir un muro, el dibujo las muestra.
- **El ejemplo no dice que sube fotos.** Sus textos (`ejemplo_…`, en `OTHER`) son propios.
- **Inicio** es una versión corta: sin proyectos, ajustes, cambiar el nombre ni borrar una pieza. Las piezas se llaman «Pieza 1», «Pieza 2»…
