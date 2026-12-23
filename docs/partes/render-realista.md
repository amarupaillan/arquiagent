# Render realista fuera del iPad

Rama `render-modal-realista`, desde `main`. Pedido del dueño del 2026-12-22: el render actual es otra vista de la maqueta; tiene que ser realista, con las texturas correctas, sin calcularse en el iPad, y antes de mandarlo la app tiene que mostrar todo para confirmarlo. Sin comprar equipos: Modal.

## Criterios

- AC-1 Propiedades dice de qué es cada parte de la pieza elegida, con el nombre del catálogo ("Acero inoxidable cepillado"). Lo que nadie eligió se marca como supuesto.
- AC-2 El techo se muestra y se esconde en la maqueta; su altura y su tipo se cambian en Propiedades del recinto.
- AC-3 Las luces se ponen, se corren, se cambian de tipo y de temperatura, y se sacan. Quedan en el plano, con versión y deshacer. Un recinto sin luces propias usa unas supuestas, y se dice.
- AC-4 "Render realista" no manda nada: abre una lista con piezas, materiales, techo, luces, cámara, tamaño y costo. Solo "Confirmar" lo manda. Con un cambio sin aceptar no se puede.
- AC-5 El render lo calcula el servidor desde la versión guardada en la base, no desde lo que diga la pantalla. Vuelve como una foto más, con su plano y su maqueta.
- AC-6 Mientras tanto se puede seguir trabajando o cerrar el iPad. Se ve en cola, en curso, listo o con error, también en la pantalla Renders.
- AC-7 Hay un tope mensual (USD 10 si no se dice otro). Un render que podría pasarlo no se manda. El mismo pedido repetido no se paga dos veces.
- AC-8 Nadie manda, ve ni cancela renders de un plano de otra organización: recibe 404. Sin sesión, 401; sin permiso para dibujar, 403.
- AC-9 Sin Modal conectado, el mismo programa corre en el computador del servidor, más chico y sin costo.
