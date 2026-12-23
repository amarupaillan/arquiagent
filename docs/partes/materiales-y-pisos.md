# Materiales, acabados y pisos de la maqueta

Rama `maqueta-materiales-pisos`, 2026-12-22. Sin unir. No tiene migraciones: todo va dentro del documento del plano.

## Qué hace

- El arquitecto dice o escribe la terminación ("piso de porcelanato gris claro 20x20, junta de 2 mm") y la app la propone. Él dice "Está bien" o "Deshacer", y queda en la versión.
- Sirve para el piso, los muros, el cielo, una pieza, una parte de una pieza y una zona del piso.
- El material es una familia. El color, el tamaño de la palmeta, la junta y la forma de ponerla son libres.
- Lo que se entiende a medias no se aplica: lo lee la IA chica o se dice qué quedó fuera.
- Las respuestas cortas ("Ok", "no, 20x20", "la segunda", "no aparece") se leen con lo último que se habló.

## Contrato para las partes de un equipo

Una terminación es `{ material, color?, tile?, joint?, laying?, rotation?, up_to_z? }` (`Finish`, en `packages/ops-schema`). `material` es un id de texto estable. `materialOf(id)` devuelve el material o `undefined`; con un id desconocido la pieza conserva su aspecto normal.

| Dónde | `target` |
|---|---|
| Piso, muros o cielo de un recinto | `r1:floor`, `r1:walls`, `r1:ceiling` |
| Lo mismo en todos | `*:floor` |
| Una cara de un muro | `w3:left` |
| Una pieza entera | `e2` |
| Una parte de una pieza | `e2/top` |
| Una zona del piso | `z1` |

Operaciones: `finish.set`, `finish.clear`, `zone.add`, `zone.delete`.

Para conectar los componentes por partes (rama `maqueta-edicion-libre`) hay tres lugares:

1. El campo `material` de cada parte usa los ids de abajo.
2. `packages/scene-core/src/talk/parts.ts` es el único archivo que sabe cómo se llaman las partes al hablar ("cubierta", "taza", "patas").
3. `apps/web/lib/library/locked.ts`, función `isLocked`, es el único lugar que decide si un equipo está bloqueado. Hoy es "tiene marca y su 3D está listo"; ahí se cambia por la etiqueta "certificado de marca".

## Ids del catálogo

- **Muros y cielo:** `pintura`, `pintura-satinada`, `pintura-electrostatica`, `pvc-sanitario`, `yeso-carton`, `cielo-americano`.
- **Palmetas:** `porcelanato`, `porcelanato-pulido`, `porcelanato-madera`, `ceramica`, `azulejo-metro`, `mosaico`, `gres`, `baldosa`.
- **Pisos continuos y tablas:** `epoxico`, `epoxico-flakes`, `microcemento`, `hormigon-afinado`, `vinilico`, `vinilico-tabla`, `piso-flotante`, `goma-antideslizante`, `aluminio-diamantado`.
- **Piedras:** `terrazo`, `marmol-blanco`, `granito-gris`, `granito-negro`, `cuarzo-blanco`, `piedra-sinterizada-negra`.
- **Metales:** `acero-inox-304`, `acero-inox-pulido`, `acero-galvanizado`, `acero-negro`, `cobre`, `cobre-envejecido`, `cobre-martillado`, `laton`, `laton-envejecido`, `bronce`, `aluminio`, `aluminio-blanco`, `aluminio-negro`, `fierro-fundido`.
- **Maderas y tableros:** `roble`, `nogal`, `pino`, `lenga`, `terciado`, `laminado`, `laminado-brillante`, `melamina`.
- **Vidrios y otros:** `vidrio`, `vidrio-esmerilado`, `vidrio-templado-gris`, `acrilico`, `esmalte-blanco`, `puerta-blanca`, `goma-negra`, `sin-definir`.

Los ids antiguos se siguen leyendo.

## Equipos de marca

Un equipo certificado no cambia de material. El asistente lo dice y ofrece elegir otro modelo o hacer una copia propia, dibujada con sus medidas. El servidor también lo rechaza: mira cómo quedaría el plano, no qué orden llegó. El piso, los muros y el cielo no se ven afectados.

Un 3D que viene de una sola pieza y no es de marca se cambia entero; si se pide una parte, se pregunta.

## Costo

- Las reglas leen casi todo: gratis y al tiro.
- Lo que no entienden lo lee Claude Haiku 5.5: cerca de USD 0,0014 y 10 segundos por frase, medido con 12 frases raras. Acertó 10; en las otras 2 preguntó en vez de equivocarse.
- Pasa por el registro de costos y el tope diario.
- Para medir de nuevo, desde `apps/web`: `AI_PROVIDER=claude-cli node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON evals/finishes.ts`.

## Lo que falta

- Probarlo en el iPad de verdad. Se probó en Chromium y WebKit con el tamaño del iPad. Hay que mirar la fluidez de los vidrios esmerilados y la espera de un material nuevo (hasta 1,5 s).
- No se sabe dejar una parte fuera ("todo el piso menos…"): se dice y se ofrece el piso entero.
- Las zonas son rectángulos; no se dibujan a mano.
- Vistas de lejos, las maderas dibujadas repiten el dibujo, y el cobre y el latón envejecidos se ven con manchas en superficies grandes. `baldosa` no trae motivos.
