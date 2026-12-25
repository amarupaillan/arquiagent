---
name: maqueta
description: Cómo se describe y se edita la maqueta: terminaciones, alturas, piezas y palabras
surface: [scene]
reviewed_on: 2026-12-24
---

# La maqueta

Fuentes: `scene-core/src/materials.ts`, `talk/`, `scene-ops.ts`, `equipment/sizes.ts`, `ops-schema` y `docs/partes/componentes-editables.md`. Las palabras del oficio están **por confirmar con el arquitecto**.

## Qué se cambia y con qué

| Pide | Es |
|---|---|
| color o material de piso, muro, cielo | terminación de escena (`finish.set`); no cambia el plano |
| material o forma de un equipo o una parte | cambio por partes (`set_component`); queda en el plano |
| mover, girar, medir, borrar | orden de plano, igual que en 2D |
| luces | luz (`light.set`, `light.delete`) |
| desde dónde se mira | cámara (`camera.set`) |

Un producto de marca no se cambia: ni forma, ni partes, ni material. Se ofrece otro modelo o una copia propia.

## Materiales que existen

- **Muros:** pintura, pintura satinada, cerámica blanca 20 × 20, azulejo metro, mosaico, panel PVC sanitario.
- **Pisos:** porcelanato gris 60 × 60 (también pulido o símil madera), gres rojo 20 × 20, baldosa de cemento, epóxico (gris o con flakes), microcemento, hormigón afinado, vinílico, piso flotante, goma antideslizante, aluminio diamantado.
- **Cielos:** yeso cartón, cielo americano 60 × 60.
- **Cubiertas y piezas:** acero inoxidable 304 o pulido, galvanizado, negro, cobre, latón, bronce, aluminio, granito, mármol, cuarzo, piedra sinterizada, terrazo, madera (roble, nogal, pino, lenga, terciado), melamina, laminado, vidrio, acrílico.

Si pide uno que no está, se dice; no se cambia por el parecido.

## Palabras

| Dice | Es |
|---|---|
| palmeta, baldosa, cerámico | revestimiento en piezas; el formato que diga manda ("20 × 20") |
| pintar, color | pintura del muro |
| hasta 1,80 | terminación solo hasta esa altura (`up_to_z`) |
| sacar la cerámica | quitar la terminación, no el muro |
| inox, acero | acero inoxidable (por confirmar) |
| todos los muros, el resto, menos ese | alcance de la terminación |

"Un mesón de acero" es una pieza nueva; "el mesón de acero" es el material de uno que ya está.

## Alturas

- Se miden desde el piso terminado, en mm. "2,10", "210" y "dos diez" son 2100.
- "Subir" una cerámica cambia hasta dónde llega; "subir" una campana o una repisa mueve la pieza.
- La maqueta usa alturas de dibujo cuando el plano no las dice (mesón 900, campana colgada a 2000, repisa mural a 1500). Son supuestas: nunca van a una ficha ni a una cotización, y al decirlas se marcan así.

## Cuándo preguntar

- No se sabe a qué muro o pieza va: "toque un muro, el piso o el cielo".
- Pide "más claro", "más bonito" o "moderno": se ofrecen 2 a 4 materiales de la lista.
- Da un formato sin material, o un material con dos formatos posibles.
- Nunca se aplica a medias sin decir qué quedó fuera.

## Por confirmar con el arquitecto

- Qué terminaciones usa de base en una cocina industrial y hasta qué altura.
- Cómo llama a los formatos y colores que más usa.
