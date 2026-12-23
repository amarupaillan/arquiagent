# Por qué la foto de Modal parece Roblox

2026-12-23. Lo escribió Render, mirando `reposteria-modal.jpg` (cocina FVDM). Amaru: "La de Modal es mil veces mejor, pero aún así está muy mala. O sea, parece un Roblox."

**No es el motor: es lo que le dimos a fotografiar.** Todo es una caja lisa, del mismo gris, con la misma luz por todos lados y sin una sola cosa encima.

Orden: de lo que más mejora la foto a lo que menos. Es mi juicio mirando la imagen; solo los puntos 2 y 3 están probados.

| # | Qué se ve | Causa | Arreglo | Le toca a |
|---|---|---|---|---|
| 1 | Hornos y cocinas de juguete: puertas planas, perillas de cilindro, sin marca ni pantalla | Formas genéricas | El 3D real de cada equipo de marca | **Catálogo** |
| 2 | El acero parece plástico rayado: vetas del ancho de un dedo, sin reflejos | La fotografía del acero trae su propia luz y sus vetas son muy gruesas | Acero cepillado calculado, que refleja la pieza | **Render**, hecho y probado en chico |
| 3 | Todo igual de iluminado, casi sin sombras; cámara desde arriba y muy abierta, que deforma los mesones | Solo paneles en el cielo; lente de 18 mm a 1,75 m | Sol por la ventana, paneles más bajos, lente de 22 mm a 1,40 m y nivelada | **Render**, hecho y probado en chico |
| 4 | Cocina vacía: nada sobre los mesones ni en las repisas | No hay objetos | Ollas, bandejas, tablas, frascos, un paño. Pocos y bien puestos, marcados como decoración | **Catálogo** los trae, **Maqueta** los pone |
| 5 | Muros y piso blancos, sin material | El plano no trae terminaciones | Preguntarlas antes de la foto; si no hay, proponer unas de cocina industrial | **Render** pregunta, **Maqueta** las guarda |
| 6 | Mesones que son un bloque: sin pliegue en el borde, sin salpicadero, patas sin regulador, puertas sin separación | Formas genéricas nuestras | Cubierta con canto doblado, salpicadero, patas con pie, luz de 3 mm entre puertas | **Maqueta** |
| 7 | Encuentros perfectos entre muro, piso y cielo | Faltan las piezas chicas | Guardapolvo sanitario curvo, enchufes, rejillas, canaletas, desagüe | **Maqueta** |
| 8 | Cantos afilados | Redondeo de 1,5 mm, que casi no se nota | 2,5 mm en el acero, ya probado. En el navegador hay que ponerlo en la forma | **Render** en la foto, **Maqueta** en pantalla |

## Lo que Render ya hizo

En `claude/focused-gates-4lw8ev`, con el procesador y sin gastar. Se enciende con `--natural`; no viene puesto. Antes y después, con la misma cámara: `spikes/s7-render-plano-real/realismo-antes.jpg` y `realismo-despues.jpg`. El "antes" usa los materiales y la luz de la foto de Modal, pero con la cámara nueva. El "después" lleva además cerámica, piso y cielo supuestos.

El sol es **supuesto**: el plano no dice dónde está el norte. Habría que preguntarlo.

**Falla encontrada:** en la rama de integración, el render rechaza toda terminación con color o medida elegida, como la cerámica. Arreglo con su prueba en `claude/render-finish-names` (`3e5a152`).

## Qué necesita Render de los demás

- **Catálogo:** GLB en metros, con sus materiales separados (acero, vidrio, plástico negro, pantalla) y cantos redondeados. Un horno y una cocina reales bastan para la próxima prueba.
- **Maqueta:** los puntos 6 y 7 en `packages/scene-core`, así sirven para la pantalla y para la foto.
