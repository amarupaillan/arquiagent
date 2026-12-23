# Componentes nuevos o cambiados

Lo que no está acá es igual al [componentes.md aprobado](/Users/amaru/Desktop/AgentLine/levanta/docs/diseno/componentes.md). Medidas en puntos; los nombres entre comillas invertidas son de [tokens.json](tokens.json). No hay colores ni tamaños de letra nuevos.

## Nuevos

### La vuelta (02)

Dice cuántas fotos van y qué lado falta. Es la pieza vista desde arriba, con la persona al centro.

- 140 × 140. Doce lados de 30 grados, con 4,4 grados de separación.
- Anillo de afuera (radio 49 a 64): fotos de muro. Anillo de adentro (32 a 46): fotos del piso, con el teléfono inclinado hacia abajo.
- Al centro, el número en 26, peso 600, `tinta`.
- **Hecho:** lleno `celeste`. **Falta:** solo borde `lapiz` de 1,4. **Lo que toca ahora:** borde `amarillo` de 2,4, hasta tres lados seguidos.
- Arriba es siempre hacia donde mira la persona: gira con ella. Con «Reducir movimiento» salta de lado en lado.
- No se toca. Los anillos no se explican: la frase de al lado dice lo mismo con palabras.

### Sello de tamaño (05, 06 y Mapa)

| Variante | Borde | Ícono |
|---|---|---|
| Sin tamaño | rayado `celeste` de 1,5 | ninguno |
| Provisional | rayado `aviso` de 2 | `aviso`, 18 |
| Con referencia | liso `celeste` de 1,5 | ninguno |

32 de alto mínimo, 12 a los lados, `radio` 4, fondo `hondo`, letra `cuerpo` en `tinta`. Pegado a la izquierda, bajo la cabeza. No se toca. **Rayado quiere decir que el tamaño no es real.** El provisional sigue visible en el Mapa y en cualquier pantalla con medidas.

### Franja de voz (05)

Lo que la app dice, escrito, con el botón que la calla. Fondo `hondo`, borde `lapiz` de 1,5, `radio` 4, 12 arriba y abajo, 16 a la izquierda. Letra `segundo` (19/25); en `05-tamano-cambio` baja a `cuerpo` porque convive con la tabla. Aparece entera, no palabra por palabra.

### Botón redondo de sonido (02, 04, 05 y 06)

46 × 46, redondo, fondo `hondo`, borde `celeste` de 1,5, ícono de 22 en `tinta`. Va dentro de la franja de voz si la hay; si no, en la cabeza, a la derecha. Sobre la cámara, a 58 del borde de arriba. Apagado cambia el ícono, no el color.

### El 3D a lápiz (04, 05 y 06)

- Vista sin perspectiva: 24 grados de giro y 33 de altura. Líneas `lapiz` de 1,6 que se pasan 10 cm en las esquinas, igual que en la planta. Muros con relleno `hondo` al 55 %.
- Los muros que quedan delante se dibujan solo en el piso, con dos rayas. Al girarlo cambia cuáles son.
- **Referencia en uso:** borde `tinta` de 2,6 sin relleno blanco, con su medida en una etiqueta de 24 de alto (`cota`).
- **No calza:** lo mismo en `aviso`; un muro, además, con su línea del piso de 4.
- Una sola cota, la del muro más largo, con ≈. Las demás están en el Mapa.
- Un dedo lo gira y dos lo agrandan. En `06-medida-tocar`, un dedo marca y dos giran.
- Mientras se arma (04) son puntos `celeste` de 0,9 a 1,5 de radio. Son adorno: no muestran avance real, los pasos sí.

### Extremos y lupa (06)

- Extremo marcado: círculo de 30 con su número, borde `tinta` de 3. Se toca en 44. En la pantalla de escribir baja a 24, porque ahí no se toca.
- El que se está poniendo: punto `amarillo` de 14 y un halo de 52 al 18 %.
- Lupa: 120 de diámetro, borde `amarillo` de 3, aumenta 2,2 veces. Va arriba y a la izquierda del dedo; si no cabe, a la derecha.

### Pasos (04)

Tres renglones de 44 con una marca de 24: visto `tinta`, círculo que gira, o círculo vacío `lapiz`. El que va, en peso 500. Con «Reducir movimiento» no gira.

### Fotos (03)

Tres columnas de 108 × 132, con 9 entre ellas. Se toca la foto entera. Orden de captura.

## Cambiados

| Componente | Qué cambia |
|---|---|
| **Cámara** | sin mira ni botón de marcar. Imagen de 508 de alto (490 a medias, 300 con letra grande). Una foto guardada prende un borde `tinta` de 4 por 120 ms |
| **Cartel** | sobre la cámara dura 3 segundos y se va solo. Es el mismo dibujo |
| **Velo** | en pausa va al 62 % sobre la cámara, para que la última foto se reconozca |
| **Pestañas** | una tercera al medir: «Ya la sabía» |
| **Teclado de medir** | sin `Saltar`; `Listo` ocupa tres filas |
| **Antes y ahora** | tabla de `renglon` de 36 que no se toca: el de antes en `celeste`, el de ahora en `tinta` y peso 500 |

**Botón amarillo.** Sigue habiendo uno por pantalla. En `02-capturar` no hay: lo que toca hacer es caminar, y el amarillo está en la vuelta.

## Íconos nuevos

`voz`, `callada`, `pausa` y `foto`, con el mismo trazo de 2 y puntas redondas. Dibujados para Levanta en `fuente/base.py`.
