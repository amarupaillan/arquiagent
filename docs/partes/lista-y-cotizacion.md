# Lista de equipos y cotización conectadas al plano

Rama `lista-equipos-cotizacion`, desde `main`. Aprobado por el dueño el 2026-12-22. Problema real: un cambio de diseño dejaba la cotización desactualizada.

## Qué resuelve

`/entregas/[id]` muestra qué se compra y qué se fabrica en un plano, con cantidades, marca, modelo, precio, subtotales, IVA y total. La lista no se guarda: se calcula cada vez desde la versión del plano, así no puede quedar vieja. Se llega desde Entregas y desde la mesa.

## Criterios

- Q-1 La lista sale de una versión guardada, la última si no se elige otra. Una propuesta sin aceptar no entra, y se avisa.
- Q-2 Mover o girar un equipo no cambia la lista ni el total. Agregarlo, quitarlo o cambiar su modelo sí, sin que nadie toque la cotización.
- Q-3 Cambiar la medida de una pieza la deja "sin precio": el precio era de la otra medida. Si vuelve a la medida anterior, vuelve su precio.
- Q-4 El precio es el de la librería si está en pesos y la pieza mide lo que dice su ficha. Una persona puede escribir otro para este plano, y borrarlo devuelve el de la librería. En otra moneda se muestra, pero no se suma.
- Q-5 Mientras falte un precio, el total dice "Total parcial" y cuántos faltan, también en el PDF y el Excel. Nunca se inventa un precio.
- Q-6 Lo que ya está en el local y lo que se retira aparece aparte y no suma.
- Q-7 Se ve qué cambió respecto de la versión anterior, o de la que se elija, y cuánto cambia el neto.
- Q-8 PDF y Excel salen de la misma cuenta que la pantalla. El Excel lleva fórmulas y una hoja con los cambios.

## Qué va en cada grupo

Se compra lo que viene de la librería y todo equipo con motor, frío o fuego. Se fabrican mesones, lavafondos, campanas, repisas y estanterías que no vienen de la librería, y los mesones de obra, ductos y zócalos del plano. Es una suposición por el nombre de la pieza: cada línea se puede pasar al otro grupo.

## Quién no puede

- `viewer` ve la lista, pero no pone precios ni baja los archivos. `architect`, `operator` y `admin` sí.
- Otra organización no ve nada. Los agentes no leen esta tabla (D48).

## De dónde sale cada dato

| Dato                                 | Origen                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Pieza, medida y cantidad             | la versión del plano (`revision.doc`)                                           |
| Marca, modelo y precio de librería   | `catalog_item`                                                                  |
| Precio puesto a mano y grupo elegido | `quote_line`, uno por plano y línea (migración `20261222160000_quote_line.sql`) |

Los precios no van en `project.settings` porque los agentes leen esa columna.

## Si se repite, van dos a la vez o falla a la mitad

Guardar dos veces el mismo precio deja uno. Si dos personas escriben la misma línea, queda el último. El precio y el grupo se guardan por separado, así uno no pisa al otro. Sin la migración, la lista funciona con los precios de la librería y la pantalla dice que falta activar los precios a mano.

## Fuera de esta parte

Guardar una copia de la cotización enviada, vigencia y exclusiones, descuentos, mano de obra e instalación, y cambio de moneda.
