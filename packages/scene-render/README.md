# scene-render

Foto borrador de una escena 3D, calculada en el procesador del equipo. No instala nada y no manda la escena a ninguna parte. Es la parte P7 de `docs/partes/maqueta-3d.md`.

```ts
import { encodePng, renderStill } from "@arquiagent/scene-render";

const foto = await renderStill(scene, { width: 1280, height: 800, spp: 64, seconds: 60 });
await writeFile("foto.png", encodePng(foto.width, foto.height, foto.rgba));
```

```
node packages/scene-render/src/cli.ts --demo --out foto.png --seconds 60
```

Desde un plano, con sus terminaciones y mirando desde donde está el visor:

```ts
import { planPhoto } from "@arquiagent/scene-render/plan";

const { camera } = viewer.view();
const foto = await renderStill(planPhoto(plan, scene, { camera }), { width: 1280, height: 800, seconds: 45 });
```

`planPhoto` supone las luces (paneles en el cielo, ventanas y sol): el plano todavía no las trae, y la foto se muestra como borrador.

## Qué recibe

`RenderScene` (`src/types.ts`): triángulos, materiales, luces, cielo, sol y cámara. Metros, `y` hacia arriba, ejes de glTF. No sabe nada del plano.

- Los colores son sRGB, igual que en `scene-core`. La textura **multiplica** el color, como en glTF: con textura, el color normal es blanco.
- La luz va en cualquier unidad, porque la exposición es automática. Solo importa la proporción entre una y otra.
- Cada ventana debería venir también en `portals`. La foto es la misma sin eso, pero con mucho más ruido.
- `opacity` menor que 1 es vidrio delgado.
- `fov_deg` es vertical, como en three.js.

## Cómo está hecho

| Archivo                | Qué hace                                                       |
| ---------------------- | -------------------------------------------------------------- |
| `pack.ts`              | revisa la escena y la deja en memoria compartida               |
| `bvh.ts`               | árbol de cajas y cruce de rayos                                |
| `sampler.ts`           | puntos al azar repetibles: misma semilla, misma foto           |
| `bsdf.ts`, `tracer.ts` | materiales y recorrido de la luz                               |
| `render.ts`            | reparte el trabajo (núcleos menos 2), tiempo máximo y cancelar |
| `denoise.ts`           | limpia el ruido sin borrar juntas ni bordes                    |
| `post.ts`, `png.ts`    | exposición, tono y archivo                                     |

## Límites

- Las caras son planas: un cilindro necesita muchos lados (64 o más) si es brillante.
- `emissive` ilumina, pero con ruido. Las lámparas van en `lights`.
- La luz concentrada que rebota en metal pulido sale más suave que en la realidad.
