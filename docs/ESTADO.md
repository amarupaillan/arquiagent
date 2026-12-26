# Estado

Etapa: 2 prueba con croquis reales. Actualizado: 2026-12-11

El dueño pidió construir sin esperar la prueba con croquis reales (etapa 2). Esa prueba se hace con la app ya andando.

- **Se puede probar hoy:** la app completa en el iPad, en el wifi de la casa. Está encendida en el Mac del dueño, y el dueño y el arquitecto ya tienen cuenta. Si se reinicia el Mac, se enciende con `infra/local-app.sh start`.
- **Sigue:** los primeros croquis del arquitecto. Meta: 7 de 10 correctos con 3 correcciones o menos.
- **Falta del dueño:** las fotos y confirmar que "Help improve Claude" está desactivado.

| Etapa                       | Terminó    | Aprobó                     | Qué quedó                                              |
| --------------------------- | ---------- | -------------------------- | ------------------------------------------------------ |
| 1 idea                      | 2026-12-11 | el dueño, en el chat (D50) | `docs/PRODUCTO.md`                                     |
| 2 prueba                    | en curso   |                            | se hace con la app y croquis reales                    |
| 3 y 4 diseño y arquitectura | 2026-12-11 |                            | en `docs/PRODUCTO.md`                                  |
| 5 construcción              | 2026-12-11 |                            | foto → plano → corrección → DXF y PDF, en `main` (#23) |

## Versión nueva (2026-12-22)

Unida en `integracion-final`, con el sí del dueño para publicarla (D58). Trae el rediseño (menú, inicio, lista y mesa), corregir hablando, tocando o con el lápiz, la maqueta 3D, el modo Render con fotos y la librería de equipos, que por ahora se usa hablando y no tiene pantalla.

- **Unido el 2026-12-23:** materiales y pisos, láminas con cortes y elevaciones, edición de piezas por partes, lápiz para marcar, comparar versiones, revisión de normas, importar PDF y CAD, lista de equipos y cotización, render realista y equipos nuevos con tipos de puerta. Detalle y lo que falta: `docs/handoff/integracion.md`.
- **Láminas de fabricación:** salen con «NO FABRICAR TODAVÍA» hasta tener las medidas reales de las piezas.
- **Antes de publicar:** respaldo de la base con `infra/backup-db.sh` (R-7).
- **Dónde corre:** en el Mac del dueño, con `infra/local-app.sh start`, y se abre por la red privada con `tailscale serve`.
- **Sin probar todavía:** el lápiz y el micrófono en el iPad de verdad, y los recorridos de Playwright con la base local.
- **Qué falta decidir:** `docs/pendientes/decisiones-2d-3d.md` y `docs/pendientes/libreria.md`.

## Render realista (2026-12-23)

Unido en la rama de integración y **apagado**: sin `RENDER_ENGINE` no se puede mandar ninguna foto. Propiedades dice y cambia el material de cada parte, la forma del techo y las luces; "Render realista" muestra todo para confirmar y recién ahí manda. La foto se calcula fuera del iPad y vuelve a Renders.

- **Probado:** de punta a punta en el Mac, con el respaldo en el procesador.
- **Sin probar:** Modal (falta la cuenta) y el iPad de verdad.
- **Falta del dueño:** la cuenta de Modal, su tope y la llave (`services/render-worker/README.md`), y aprobar D60.
- **Ojo:** un plano con luces no lo abre la versión anterior de la app.
- **Lista y cotización:** la lista de equipos y la cotización de cada plano, que siguen al plano (`docs/partes/lista-y-cotizacion.md`). Para escribir precios falta aplicar `supabase/paquete/etapa-0-aplicar.sql`, después de `papelera-aplicar.sql`.
- **Cuadro de instalaciones:** qué pide cada equipo del plano en electricidad, gas, agua, desagüe y extracción, según su ficha (`docs/partes/cuadro-instalaciones.md`).
