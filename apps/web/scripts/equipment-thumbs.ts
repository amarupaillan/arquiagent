/**
 * Dibuja la imagen de cada pieza genérica con el mismo motor de la foto borrador.
 *   node apps/web/scripts/equipment-thumbs.ts <carpeta>
 * Deja un PNG por tipo. Las que usa la app están en `public/equipos`, en JPEG.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { apply, emptyDoc } from "@arquiagent/plan-core";
import { emptyScene } from "@arquiagent/scene-core";

import { encodePng, renderStill } from "../../../packages/scene-render/src/index.ts";
import { planPhoto } from "../../../packages/scene-render/src/plan.ts";
import type { Triangles } from "../../../packages/scene-render/src/types.ts";
import { GENERIC } from "../lib/library/kinds.ts";
import { placeProduct } from "../lib/library/place.ts";

/** Sin la losa de muestra: todo lo que queda bajo el nivel del piso. */
function onlyPiece({ positions, uvs, material }: Triangles): Triangles {
  const keep = [...material.keys()].filter((i) =>
    [1, 4, 7].some((corner) => positions[i * 9 + corner]! > 0.001),
  );
  const take = (from: Float32Array, each: number): Float32Array =>
    Float32Array.from(keep.flatMap((i) => [...from.subarray(i * each, (i + 1) * each)]));
  return {
    positions: take(positions, 9),
    ...(uvs ? { uvs: take(uvs, 6) } : {}),
    material: Uint32Array.from(keep, (i) => material[i]!),
  };
}

/** Gris del fondo, igual en todas. */
const BACKDROP = 232;

const [folder, only] = process.argv.slice(2);
if (!folder) throw new Error("Falta la carpeta.");
await mkdir(folder, { recursive: true });

for (const product of GENERIC) {
  const kind = product.id.replace("base:", "");
  if (only && kind !== only) continue;
  const commands = placeProduct(emptyDoc(), product, {
    id: "e-1",
    at: { x: 0, y: 0 },
    rotation: 0,
  });
  const ops = commands?.flatMap((command) => (command.verb === "raw" ? command.ops : [])) ?? [];
  const placed = apply(emptyDoc(), ops);
  if (!placed.ok || !product.dims) throw new Error(`${kind}: ${JSON.stringify(placed)}`);

  // Se mide lo dibujado y no la ficha: una campana cuelga y un lavafondos tiene grifería.
  const target = { position: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 0, z: 0 }, fov_deg: 24 };
  const { positions } = onlyPiece(
    planPhoto(placed.value, emptyScene("p"), { camera: target }).triangles,
  );
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  positions.forEach((value, index) => {
    low[index % 3] = Math.min(low[index % 3]!, value);
    high[index % 3] = Math.max(high[index % 3]!, value);
  });
  const middle = low.map((value, axis) => ((value + high[axis]!) / 2) * 1000);
  const size = Math.hypot(...low.map((value, axis) => high[axis]! - value)) * 1000;
  const away = size * 2.5;
  // De frente, un poco a la derecha y desde arriba. En el plano, +y es hacia quien mira.
  const [x, y, z] = [0.52, 0.76, 0.42];
  const scene = planPhoto(placed.value, emptyScene("p"), {
    camera: {
      position: { x: middle[0]! + x * away, y: middle[2]! + y * away, z: middle[1]! + z * away },
      target: { x: middle[0]!, y: middle[2]!, z: middle[1]! },
      fov_deg: 24,
    },
  });
  const photo = await renderStill(
    {
      ...scene,
      triangles: onlyPiece(scene.triangles),
      lights: [],
      sky: { zenith: [9, 9.2, 9.6], horizon: [9, 9.1, 9.3], ground: [8.6, 8.7, 8.9] },
      sun: { direction: [-0.55, 0.75, 0.6], irradiance: [16, 15.4, 14.6], radius_deg: 6 },
    },
    { width: 480, height: 360, spp: 128, seconds: 30, exposure_ev: 0.75 },
  );
  // La exposición es automática y cada pieza sale con otro fondo: se llevan todas al mismo.
  const gain = BACKDROP / photo.rgba[1]!;
  photo.rgba.forEach((value, index) => {
    if (index % 4 !== 3) photo.rgba[index] = Math.min(255, Math.round(value * gain));
  });
  await writeFile(join(folder, `${kind}.png`), encodePng(photo.width, photo.height, photo.rgba));
  console.log(kind);
}
