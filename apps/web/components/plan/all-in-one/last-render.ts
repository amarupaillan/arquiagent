import type { Doc } from "@arquiagent/plan-core";
import { planSolids, type Shape } from "@arquiagent/scene-core";
import { fovOf, SHIFT } from "@arquiagent/scene-view/photographer";
import { screenPoint } from "@arquiagent/scene-view/screen";

import type { SavedPhoto } from "../../../lib/photos/types";
import { type Box, boxOf } from "../geometry";

/** Más chico que esto en la foto, el marco no se distingue. En partes de la foto. */
const MIN_PART = 0.004;

interface Spot {
  x: number;
  y: number;
  z: number;
}

/**
 * Dónde sale una pieza en una foto guardada, en partes de la foto (0 a 1). `doc` es el plano de la
 * versión de la foto, no el de ahora. null: no sale, o queda detrás de quien mira. No sabe si algo la
 * tapa: el marco dice dónde está, aunque no se vea entera.
 */
export function pieceInPhoto(doc: Doc, id: string, photo: SavedPhoto): Box | null {
  const { camera, width, height } = photo;
  const look = { ...camera, fov_deg: fovOf(camera.lens, width / height), width, height };
  const corners = planSolids(doc)
    .solids.filter((solid) => solid.entity === id)
    .flatMap((solid) => cornersOf(solid.shape));
  // Con una esquina detrás de la cámara no hay marco que se pueda confiar.
  const seen = corners.map((p) => screenPoint(p, look));
  const points = seen.filter((p) => p !== null);
  if (points.length === 0 || points.length < seen.length) return null;
  const box = boxOf(points);
  const cut = {
    x0: Math.max(0, box.x0 / width),
    y0: Math.max(0, box.y0 / height - SHIFT),
    x1: Math.min(1, box.x1 / width),
    y1: Math.min(1, box.y1 / height - SHIFT),
  };
  return cut.x1 - cut.x0 < MIN_PART || cut.y1 - cut.y0 < MIN_PART ? null : cut;
}

/** De milímetros del plano a los metros de la cámara, con y hacia arriba. */
const toScene = ({ x, y, z }: Spot): Spot => ({ x: x / 1000, y: z / 1000, z: y / 1000 });

function cornersOf(shape: Shape): Spot[] {
  switch (shape.kind) {
    case "prism":
      return shape.footprint.flatMap(({ x, y }) =>
        [shape.z0, shape.z1].map((z) => toScene({ x, y, z })),
      );
    case "tube":
      return [[shape.from, shape.r0] as const, [shape.to, shape.r1] as const].flatMap(([at, r]) =>
        [-r, r].flatMap((dx) =>
          [-r, r].map((dy) => toScene({ x: at.x + dx, y: at.y + dy, z: at.z })),
        ),
      );
    case "extrusion": {
      const { from, to, section } = shape;
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      // `s` va a la derecha mirando a lo largo, con y hacia abajo en el plano.
      const right = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
      return [from, to].flatMap((at) =>
        section.map(({ s, z }) =>
          toScene({ x: at.x + right.x * s, y: at.y + right.y * s, z: at.z + z }),
        ),
      );
    }
    case "group":
      return shape.shapes.flatMap(cornersOf);
  }
}
