# Papelera, Entregas y menú completo

Rama `pantallas-entregas-papelera`, desde `main`. Área: app. Pedido por el dueño el 2026-12-22, junto con las pantallas de Librería, Levantamientos y Renders, que hacen otras dos conversaciones.

## Qué resuelve

El menú nombraba cinco secciones como "Próximamente", sin enlace, porque sus pantallas no existían. Ahora todas se abren. Un plano que sobra se manda a la papelera y se recupera; los archivos de cada plano se bajan y se comparten sin entrar a la mesa.

## Criterios

- P-1 Mandar un plano a la papelera lo saca de "Mis planos", del inicio, del menú, de Entregas y de las listas de proyectos. Recuperarlo lo devuelve con todas sus versiones.
- P-2 Un plano en la papelera no se abre, no se cambia y no se exporta, tampoco con su dirección: se dice dónde está.
- P-3 Mientras la IA lee un plano no se puede mandar a la papelera: se pide esperar.
- P-4 "Borrar para siempre" pide confirmación, solo actúa sobre algo que está en la papelera y solo si no tiene versiones ni fondo guardado. La base rechaza borrar versiones (R-3): a los demás se les explica por qué se quedan.
- P-5 Entregas muestra la última versión guardada de cada plano (hasta 60, los creados más recientemente, igual que "Mis planos"), nunca una propuesta sin aceptar, y avisa cuando hay una. Las versiones anteriores también se bajan.
- P-6 Compartir usa el menú del iPad. Si el navegador no puede, se dice y queda bajar el archivo.
- P-7 El menú enlaza todas las secciones. "Renders" se ofrece solo a quien puede dibujar.

## Quién no puede

- `viewer` ve la papelera, pero no manda, recupera ni borra. `architect` manda y recupera, pero no borra para siempre (D34, D57).
- `viewer` y `operator` ven Entregas sin botones: bajar archivos es de `architect` y `admin`, igual que en la mesa.
- Otra organización no ve nada.

## Si se repite, van dos a la vez o falla a la mitad

Mandar dos veces conserva la primera fecha. Los cambios de un plano van de a uno. Si alguien lo recupera justo antes de que otro lo borre, no se borra. Una escritura cuenta solo si la base devolvió la fila.

## De dónde sale cada dato

La app no guarda los archivos que exporta: cada PDF y DXF se hace al pedirlo, desde una versión guardada que no cambia. Por eso Entregas muestra versiones, no un registro de envíos.

## Fuera de esta parte

Borrar para siempre un plano con versiones (necesita una migración y una decisión del dueño). Registrar a quién se le entregó. Mandar correos.
