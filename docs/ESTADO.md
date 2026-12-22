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

## En ramas, sin publicar (2026-12-22)

Nada de esto está en la app que se usa. Lo que hay que decidir está en `docs/pendientes/decisiones-2d-3d.md`.

- **`redesign-ui`:** el rediseño aprobado por el dueño el 2026-12-22: menú lateral, inicio (`/inicio`), lista de planos y editor listos. El editor tiene un panel con las medidas de la pieza elegida (Propiedades), la conversación y el historial. Faltan la librería, la papelera, los levantamientos y las entregas. Además, la mesa nueva. Se corrige tocando, hablando, escribiendo o con el lápiz; la app pregunta de a una cosa, guarda qué entendió mal y muestra el historial.
- **`orq-3d-render`:** la maqueta que sale del plano, con terminaciones y foto fija.
- **`integracion-2d-3d`:** las dos juntas, para probarlas en este computador con planos de ejemplo.
- **`maqueta-y-render`:** sale de la anterior. El chat atiende según el modo, la maqueta agrega y corre muros, y hay un modo Render con fotos. Encargo en `docs/partes/chat-por-modo-y-render.md`.
