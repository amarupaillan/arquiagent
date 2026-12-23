# Parte: pantallas de Levantamientos y Renders

Encargo del dueño del 2026-12-22: "las pantallas de toda la app". Rama `pantallas-levantamientos-renders`. Sin migraciones.

## Levantamientos

- `/levantamientos`: las piezas medidas con Levanta (`levanta.survey`), agrupadas por el proyecto que se escribió en el teléfono. Dice cuántas medidas faltan por comprobar y si ya es un plano.
- `/levantamientos/[id]`: el dibujo con sus cotas, todas las medidas con su instrumento (≈ si nadie la comprobó), lo que no calza y los planos que salieron de ahí.
- **Pasar a plano**: crea un plano nuevo con `levanta.import_plan`, que guarda plano y enlace en un solo paso. Repetirlo devuelve el mismo plano. Si se vuelve a medir, ofrece hacer otro; el que ya existe no cambia.

| Regla | Dónde |
|---|---|
| Lo que llega de Levanta se valida entero (`result`, versiones 1 y 2; la 2 es la de `packages/scan-contract`); lo que no se entiende se dice y no se adivina | `lib/surveys/result.ts` |
| Cada muro del plano devuelve su medida interior, con 1 mm de holgura; si no, no se crea nada | `lib/surveys/convert.ts` |
| Una puerta o ventana que no cabe queda fuera, y la pantalla dice cuál | `lib/surveys/convert.ts` |
| Una medida de cámara (`estimada`) nunca queda comprobada: va con ≈ y su error, y en el plano es un supuesto | `lib/surveys/words.ts`, `convert.ts` |
| Un plano con medidas de cámara lo dice en su lámina, en el PDF y en el DXF | `lib/plans/sheet-file.ts`, `services/cad-worker` |
| Con la escala provisional no se pasa a plano: falta una medida real. Decisión segura del orquestador; el dueño la puede cambiar | `lib/surveys/store.ts` |
| Con más de 25 equipos el dibujo va sin sus nombres, para que no se trabe | `lib/surveys/facts.ts` |
| Los equipos de la versión 2 pasan al plano como existentes; el que nadie confirmó, como supuesto y con su nombre entre signos de pregunta | `lib/surveys/convert.ts`, `facts.ts` |
| Las instalaciones no caben todavía en el plano: la pantalla las nombra una por una | `lib/surveys/convert.ts` |
| Ven todos los miembros; pasan a plano solo `architect` y `admin` (también lo exige la base) | `levantamientos/actions.ts` |

Dos cosas distintas del diseño de `20-base-de-datos-compartida.md`: los avisos se muestran en la pantalla del levantamiento y no como notas del plano, porque una nota se dibuja como nombre de recinto; y no se marca `baseline_revision_id`, que la app todavía no usa.

## Renders

- `/renders`: las fotos del botón Foto, de todos los planos, la más nueva primero. Se filtran por plano y se cargan de a 24.
- `/renders/[plano]/[foto]`: la foto, y el plano y la maqueta guardados con ella, no los de ahora. Avisa si el plano cambió después.
- Solo `architect` y `admin`, igual que la ruta que entrega las fotos. Las de un plano en la papelera no aparecen mientras esté ahí.
- Las fotos siguen en la carpeta de datos del Mac (`ARQUIAGENT_DATA_DIR`), no en Supabase.

## Falta

- **Del dueño:** en Supabase, Settings > API > Exposed schemas, agregar `levanta`. Hasta entonces la pantalla dice "Falta conectar Levanta".
- **Sin piezas reales:** `levanta.survey` está vacía. La app Levanta (`apps/levanta`) ya sabe subirlas, pero la subida sigue cerrada hasta que Amaru apruebe guardar las fotos. En la demostración (`pnpm demo`) hay cuatro piezas de ejemplo; "Cocina con cámara" es de la versión 2.
- **Sin comprobar:** la lectura por la API real de Supabase, porque el esquema no está visible.
- **Límite conocido:** una puerta o ventana a menos de medio espesor de una esquina que entra no cabe en el eje del muro. Queda fuera y la pantalla lo dice.
