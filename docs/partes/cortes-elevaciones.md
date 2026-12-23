# Láminas: elevaciones, cortes y fabricación

Rama `cortes-elevaciones`. Aprobado por el dueño el 2026-12-22, 23:48. Una sesión escribe y otra revisa (D52).

## Qué se pidió

1. La elevación de cada muro, sacada de la maqueta, con equipos, repisas, campana, alturas y cotas.
2. Cortes por una línea que la persona dibuja en el plano.
3. Planos de fabricación de lo propio (mesones, repisas, mesas), nunca de equipos de marca: vistas, cotas, material y lista de piezas. PDF y DXF.

## Cómo funciona

```
PlanDoc → planSolids (la misma maqueta) → scene-core/drawings → páginas ya resueltas
                                                      ├── pantalla /planos/<id>/laminas (SVG)
                                                      └── cad_worker.views_sheet → DXF → PDF
```

- `packages/scene-core/src/drawings/` decide todo: líneas a la vista, cotas, escala, papel y lista. La pantalla y el exportador solo dibujan lo que recibe cada uno, así muestran lo mismo.
- En una elevación los equipos se miran desde adelante y el edificio se corta al pie del muro, para que un cielo inclinado muestre el alto que tiene ahí. Lo que el corte atraviesa sale relleno.
- Las láminas salen siempre de una versión guardada. Una propuesta en azul sin aceptar no entra.
- La línea del corte queda en ese equipo (`localStorage`), no en el plano: guardarla en el plano cambia el contrato y es otra parte.

## Criterios

- AC-1 Cada cara de muro que da a un recinto tiene su elevación, vista desde adentro y sin espejar.
- AC-2 Un equipo apoyado en el muro sale en su lugar, con su altura; lo que queda detrás de otra cosa no se dibuja.
- AC-3 Una altura que nadie dijo sale con ≈ y la lámina lo explica.
- AC-4 El corte pasa por la línea dibujada; se puede mirar hacia el otro lado.
- AC-5 Un equipo de marca (con `catalog_id`) o que no sea mesón, mesa, repisa o estantería no tiene plano de fabricación.
- AC-6 La lista de piezas suma lo mismo que las piezas dibujadas.
- AC-7 Si falta un dato para fabricar, la lámina dice «No fabricar» y qué falta.
- AC-8 PDF a escala y DXF en milímetros, sin errores de formato.
- AC-9 Quien no dibuja no baja archivos (403). Un plano ajeno es 404. Uno en la papelera, 409.

## Punto de integración: partes editables

El esquema de partes lo define otra rama (`maqueta-edicion-libre`, `docs/partes/componentes-editables.md`), que al escribir esto no estaba en `main`. Aquí todo pasa por una sola función:

`componentOf(plan, id): Component | undefined` en `packages/scene-core/src/drawings/component.ts`.

Hoy arma las piezas con las formas con que se dibuja la maqueta, que son proporciones y no medidas de taller: por eso salen con `confirmed: false` y ≈. Cuando exista el esquema, se cambia solo el cuerpo de esa función: por cada parte, su `shape` en los ejes de la pieza, su medida, su material y `confirmed: true` si la persona lo dijo. Vistas, cotas, lista, avisos, PDF y DXF siguen igual.

## Fuera de esta parte

Guardar los cortes en el plano, mesones de obra (`elements`), uniones, soldaduras, plegados y despiece de plancha.
