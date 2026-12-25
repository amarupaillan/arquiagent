# Por qué la foto de Modal parece Roblox

2026-12-23. Lo escribió Render, mirando `reposteria-modal.jpg` (cocina Plano A). Amaru: "La de Modal es mil veces mejor, pero aún así está muy mala. O sea, parece un Roblox."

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

En `una rama de pruebas ya borrada`, con el procesador y sin gastar. Se enciende con `--natural`; no viene puesto. Antes y después, con la misma cámara: `una carpeta de pruebas ya borradarealismo-antes.jpg` y `realismo-despues.jpg`. El "antes" usa los materiales y la luz de la foto de Modal, pero con la cámara nueva. El "después" lleva además cerámica, piso y cielo supuestos.

El sol es **supuesto**: el plano no dice dónde está el norte. Habría que preguntarlo.

**Falla encontrada:** en la rama de integración, el render rechaza toda terminación con color o medida elegida, como la cerámica. Arreglo con su prueba en `claude/render-finish-names` (`3e5a152`).

## Qué necesita Render de los demás

- **Catálogo:** GLB en metros, con sus materiales separados (acero, vidrio, plástico negro, pantalla) y cantos redondeados. Un horno y una cocina reales bastan para la próxima prueba.
- **Maqueta:** los puntos 6 y 7 en `packages/scene-core`, así sirven para la pantalla y para la foto.

## ¿Sculta lo hace mejor? No: no hace fotos

Probado con `sculta-3d` 0.4.6 de npm, el mismo número de versión del commit fijado (no es ese commit exacto), con la misma cocina y sin gastar. Imagen al lado de la de Blender: `una carpeta de pruebas ya borradasculta-y-blender.jpg`.

- Entrega un dibujo azul de las formas, con sombreado simple. Demoró medio segundo.
- No deja poner la cámara adentro. Solo tiene vistas fijas: frente, atrás, lados, arriba, en ángulo, o cuatro juntas (`docs/reference/cli.md` del paquete, opción `--view`).
- En la imagen no hay materiales, reflejos ni luces de la cocina. Su README la llama vista de estudio, sin tarjeta gráfica.

Sculta sirve para **armar** formas y sacar STEP. La foto la hace Blender.

## Plan de rapidez y costo

Meta propuesta por el coordinador: menos de 1 minuto y menos de USD 0,03 por foto.

**Medido** con el procesador, la escena nueva a 480 × 300, siempre con limpieza de ruido:

| Rayos | Tiempo | Parecido con la de 512 (PSNR, más es mejor) |
|---|---|---|
| 64 | 34 s | 37,0 dB |
| 128 | 60 s | 38,3 dB |
| 256 | 118 s | 39,4 dB |
| 512 | 252,7 s | referencia |

Mirando de cerca, con 128 solo se pierde algo de detalle en los reflejos del vidrio del horno.

**Calculado, no medido,** desde la foto de Modal (1920 × 1200, 1024 rayos, 266 s, T4) y sumando 10 s de partida:

| Foto de 1920 × 1200 en T4 | Tiempo | Costo |
|---|---|---|
| **128 rayos (recomendada)** | unos 50 s | unos USD 0,012 |
| 256 rayos | unos 85 s | unos USD 0,02 |

Pasos, en orden:

1. **128 rayos con limpieza de ruido.** Ya está listo; es un número del paquete. Con esto se llegaría a la meta.
2. **Borrador antes de la foto:** 960 píxeles y 64 rayos, para aprobar cámara y luz. Corrección: en Modal ahorra poco. Partir y los 20 s de espera antes de apagarse se pagan igual, así que un borrador cuesta más de la mitad que la foto. Conviene si evita repetir la 4K.
3. **No repetir:** si plano, materiales, luces y cámara no cambiaron, se devuelve la foto guardada. Si solo cambia la cámara, se reusa la escena, pero eso ahorra apenas unos 2 s: casi todo el tiempo son los rayos.
4. **Varias cámaras en una misma partida:** se paga una sola vez el encendido.
5. **Otra tarjeta, solo si conviene.** Con la máquina incluida, una L4 cuesta 1,2 veces lo de una T4 por segundo; una A10, 1,5; una L40S, 2,7 (modal.com/pricing, 2026-12-23). Sale más barata solo si es más rápida que eso. No encontré velocidades confiables: hay que medirlo con una foto en cada una, y necesita el sí de Amaru.

La escena va a pesar más con los 3D reales de marca y objetos. Los tiempos hay que volver a medirlos entonces.

## Opción aparte, sin construir: pasada final de IA

Una IA de imagen puede dar textura y desorden real sobre la foto de Blender. **No la recomiendo por ahora.**

- **Cambia lo que no debe:** perillas, marcas, medidas, número de quemadores. En una entrega eso es un dato técnico inventado.
- **Puede parecer IA,** justo lo que Amaru no quiere, y dos fotos de la misma cocina pueden no calzar.
- **Privacidad:** la cocina del cliente saldría a otro proveedor.
- Hoy la IA solo se permite para personas. Cambiarlo es decisión de Amaru.

Si algún día se prueba: pasada suave, equipos tapados para que no los toque, comparación automática de bordes contra la foto original, y la original siempre guardada. Primero conviene agotar los puntos 1 a 6 de arriba.

## Prueba: equipos modelados por nosotros y objetos (2026-12-23)

**Funciona, y es lo que más cambió la foto.** Un horno de 10 bandejas y una cocina de 4 quemadores, sin marca y con el tamaño de una ficha, más ollas, tablas, bandejas y una caja. Procesador, sin gasto, misma cocina y misma cámara: `una carpeta de pruebas ya borradadetalle-cocina.jpg`; de cerca, `detalle-horno.jpg` y `detalle-quemadores.jpg`. Antes: `realismo-despues.jpg`.

| | Horno | Cocina |
|---|---|---|
| Hacerlo | unos 3 minutos | unos 3 minutos |
| Triángulos | 51 mil | 48 mil |
| Archivo | 1,7 MB | 1,5 MB |

- Los minutos son de Claude, incluidas la búsqueda de medidas y una corrección. El tiempo se midió para los dos juntos; el reparto es aproximado. No incluye la revisión de un arquitecto, que falta.
- **La foto no demora más por el detalle:** 153 s a 800 × 500 con 128 rayos; antes, 207 s con 160. Es casi el mismo tiempo por rayo.
- Es un camino para los equipos más usados, mientras no haya 3D de fabricantes. Salen de medidas, así que uno mismo puede servir para varios anchos si se programa así; hoy cada uno tiene un tamaño fijo.
- **Límites:** es un equipo genérico, no el modelo que se va a vender, y hay que decirlo en la entrega. Solo el tamaño de afuera viene de una ficha. 50 mil triángulos por equipo puede ser mucho para la pantalla del iPad: no está probado, y ahí convendría una versión liviana.
- Los objetos son CC0 de Poly Haven y las bandejas son nuestras. Es decoración y no está en el plano.

**Lo que sigue pareciendo falso:** los mesones y las campanas, que todavía son bloques lisos. Son los puntos 6 y 7, de Maqueta. Para esta prueba no se tocó `scene-core`.

## Pendiente: qué tarjeta usa la app

La app está escrita para una L40S (D45) y aparta USD 0,56 por render, más que el tope de USD 0,20 que puso Amaru. **Recomiendo la T4:** es la única medida y, bajando el máximo de cálculo de 600 a 540 s, lo más que puede costar un pedido queda en USD 0,20. No lo cambié: D45 es una decisión registrada y falta el sí.
