# A · Formato v2 y su lector en ArquiAgent

Rama `levanta-v2-formato`. Área: `apps/web/lib/surveys/**`, `apps/web/components` y rutas de Levantamientos, sus pruebas y la demo. Lee `docs/levanta-v2/plan.md`, `packages/scan-contract/src/result.ts` y `docs/partes/levantamientos-y-renders.md`.

**Objetivo.** ArquiAgent lee `survey_version.result` con `schema_version` 2 antes de que Levanta lo mande. Lo guardado en v1 no cambia en nada.

## Criterios

- **AC-A1** `schema_version` 1 da exactamente lo mismo que hoy, con las pruebas actuales sin tocar. 3 o más: no se adivina, como hoy.
- **AC-A2** Un resultado v2 inválido no se dibuja ni a medias. Pasa por las mismas revisiones de contorno que v1 (sentido del reloj, sin cruces).
- **AC-A3** Una medida `estimada` nunca aparece como verificada: ni en la pantalla, ni en `facts` del plano (`sure` no es `verified`), y conserva su `error_mm`. Se muestra con ≈ y su error, por ejemplo «≈ 5,02 m ± 3 cm».
- **AC-A4** El detalle dice qué referencia da la escala («Escala: el horno, 900 mm») y, si es provisional, lo avisa arriba con palabras.
- **AC-A5** «Pasar a plano» lleva los equipos al plano como existentes, en su lugar, con su giro y su altura. Se prueba con la cocina en L: posición y giro correctos con la y invertida, comparando esquinas y no solo centros.
- **AC-A6** Las instalaciones y lo que no cabe en el plano salen en la lista de lo que quedó fuera, en palabras. Nada desaparece callado.
- **AC-A7** Un equipo sin confirmar se ve distinto y así lo dice. Pasa al plano como supuesto.
- **AC-A8** La demo (`infra/demo.sh`) muestra una pieza v2 inventada, si hoy la demo muestra levantamientos. Si no, se dice en el informe.

Quién no puede: nada cambia en permisos. Si se repite o van dos a la vez: rige `import_plan`, que no se toca.

**Fuera:** migraciones, la app del teléfono, un tipo nuevo de instalación en el plano.
