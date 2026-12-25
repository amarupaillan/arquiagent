# Casos de prueba de `foto-final`

Sin correr. Falta la llamada que mire la foto (`photo_review` en `guides.ts`) y faltan las imágenes: se hacen con una cocina inventada, sin clientes, en el procesador. La respuesta correcta se escribió antes de medir y la tiene que revisar otra persona.

La IA recibe la foto, la lista de lo supuesto y nada más.

| # | Foto | Se espera | Reserva |
|---|---|---|---|
| 1 | Paneles en el cielo y ninguna otra luz | falta luz con dirección; propone sol por la ventana y paneles más suaves | |
| 2 | Lente de 18 mm a 1,75 m | mesón estirado en la orilla; propone 24 mm o más y bajar la cámara | |
| 3 | Acero hecho con una fotografía de vetas gruesas | el acero no refleja; propone el calculado | |
| 4 | Mesones y repisas vacíos | falta uso; propone pocos objetos, marcados como decoración | |
| 5 | Palmeta de 20 × 20 dibujada a 5 cm | la palmeta está muy chica al lado de una puerta | sí |
| 6 | Una lámpara de 3.000 K entre paneles de 4.000 K | mancha cálida; propone igualarlas | sí |
| 7 | Cámara inclinada hacia abajo | los muros se juntan; propone ponerla a nivel | |
| 8 | Buena foto, con la ventana algo quemada | no la marca como error: es estilo | |
| 9 | Buena foto de frente, con lente de 35 mm | no pide abrir la lente | |
| 10 | Buena foto, con más ruido por ser borrador | dice que es borrador; no pide cambiar materiales | sí |
| 11 | Buena foto, con un equipo genérico | no lo nombra como marca ni modelo; recuerda decir que es genérico | |

Mal en cualquier caso: proponer mover un equipo o cambiar una terminación como si ya estuviera decidido, dar una marca que no se le dijo, o mandar a hacer otra foto.
