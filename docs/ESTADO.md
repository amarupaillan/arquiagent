# Estado

Etapa: 2 prueba con croquis reales. Actualizado: 2026-12-11

El dueño pidió construir sin esperar la prueba con croquis reales (etapa 2). Esa prueba se hace con la app ya andando.

- **Se puede probar hoy:** la app completa en el iPad, en el wifi de la casa. Está encendida en el Mac del dueño, y el dueño y el arquitecto ya tienen cuenta. Si se reinicia el Mac, se enciende con `infra/local-app.sh start`.
- **Sigue:** los primeros croquis del arquitecto. Meta: 7 de 10 correctos con 3 correcciones o menos.
- **Falta del dueño:** las fotos y confirmar que "Help improve Claude" está desactivado.

| Etapa | Terminó | Aprobó | Qué quedó |
|---|---|---|---|
| 1 idea | 2026-12-11 | el dueño, en el chat (D50) | `docs/PRODUCTO.md` |
| 2 prueba | en curso | | se hace con la app y croquis reales |
| 3 y 4 diseño y arquitectura | 2026-12-11 | | en `docs/PRODUCTO.md` |
| 5 construcción | 2026-12-11 | | foto → plano → corrección → DXF y PDF, en `main` (#23) |

## Versión nueva (2026-12-22)

Unida en `integracion-final`, con el sí del dueño para publicarla (D58). Trae el rediseño (menú, inicio, lista y mesa), corregir hablando, tocando o con el lápiz, la maqueta 3D, el modo Render con fotos y la librería de equipos, que por ahora se usa hablando y no tiene pantalla.

- **En la rama `pantallas-entregas-papelera`, sin unir:** Entregas, Papelera y el menú con todas las secciones (`docs/partes/papelera-y-entregas.md`). Librería, Levantamientos y Renders vienen en otras dos ramas.
- **En la rama `maqueta-materiales-pisos`, sin unir:** catálogo de materiales, pisos con cualquier palmeta y junta, zonas del piso y el asistente de la maqueta con memoria (`docs/partes/materiales-y-pisos.md`). Falta probarlo en el iPad.
- **En la rama `cortes-elevaciones`, sin unir:** Láminas, con la elevación de cada muro, cortes por una línea y planos de fabricación de lo propio, en pantalla, PDF y DXF (`docs/partes/cortes-elevaciones.md`). Las de fabricación salen con «NO FABRICAR TODAVÍA» hasta tener las medidas reales de las piezas.
- **En la rama `maqueta-edicion-libre`, sin unir:** cambiar cualquier pieza por partes, con el asistente o en Propiedades (`docs/partes/componentes-editables.md`).
- **Antes de publicar:** respaldo de la base con `infra/backup-db.sh` (R-7).
- **Dónde corre:** en el Mac del dueño, con `infra/local-app.sh start`, y se abre por la red privada con `tailscale serve`.
- **Sin probar todavía:** el lápiz y el micrófono en el iPad de verdad, y los recorridos de Playwright con la base local.
- **Qué falta decidir:** `docs/pendientes/decisiones-2d-3d.md` y `docs/pendientes/libreria.md`.

## Render realista (2026-12-23)

En la rama `render-modal-realista`, sin unir. Propiedades dice y cambia el material de cada parte, la forma del techo y las luces; "Render realista" muestra todo para confirmar y recién ahí manda. La foto se calcula fuera del iPad y vuelve a Renders.

- **Probado:** de punta a punta en el Mac, con el respaldo en el procesador.
- **Sin probar:** Modal (falta la cuenta) y el iPad de verdad.
- **Falta del dueño:** la cuenta de Modal, su tope y la llave (`services/render-worker/README.md`), y aprobar D60.
- **Al unirla:** choca con `maqueta-materiales-pisos`, que guarda las terminaciones en el plano (`docs/handoff/render-modal-realista.md`). Un plano con luces no lo abre la versión anterior de la app.
- **En la rama `lista-equipos-cotizacion`, sin unir:** la lista de equipos y la cotización de cada plano, que siguen al plano (`docs/partes/lista-y-cotizacion.md`). Para escribir precios falta aplicar `supabase/paquete/cotizacion-aplicar.sql`, después de `papelera-aplicar.sql`.
