import type { Point3 } from "@arquiagent/scan-contract";
import { ceilingOf, elementsOf } from "./elements.ts";
import type { ScanResult } from "./room.ts";
import type { Dot } from "./view3d.ts";

export interface Patch {
  points: Dot[];
  /** 0 is the darkest and 1 the lightest: the screen turns it into colours of the design. */
  light: number;
}

const NEAR = 0.06;

/**
 * What the camera would see of a made-up room, in simple perspective: only for the example, where
 * there is no camera. Painted from far to near.
 */
export function sceneFrom(
  result: Pick<ScanResult, "geometry" | "names">,
  eye: Point3,
  { heading, below }: { heading: number; below: number },
  size: { width: number; height: number },
): Patch[] {
  const [h, b] = [(heading * Math.PI) / 180, (below * Math.PI) / 180];
  const ahead = { x: Math.sin(h) * Math.cos(b), y: Math.cos(h) * Math.cos(b), z: -Math.sin(b) };
  const right = { x: Math.cos(h), y: -Math.sin(h), z: 0 };
  const up = { x: Math.sin(h) * Math.sin(b), y: Math.cos(h) * Math.sin(b), z: Math.cos(b) };
  const focal = 0.62 * Math.max(size.width, size.height);
  const seen = (p: Point3): Point3 => {
    const d = { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
    const along = (axis: Point3) => d.x * axis.x + d.y * axis.y + d.z * axis.z;
    return { x: along(right), y: along(up), z: along(ahead) };
  };
  const patch = (points: Point3[], light: number): Patch[] => {
    const camera = points.map(seen);
    const cut = camera.flatMap((a, i) => {
      const next = camera[(i + 1) % camera.length] as Point3;
      const kept = a.z > NEAR ? [a] : [];
      if (a.z > NEAR === next.z > NEAR) return kept;
      const k = (NEAR - a.z) / (next.z - a.z);
      return [...kept, { x: a.x + (next.x - a.x) * k, y: a.y + (next.y - a.y) * k, z: NEAR }];
    });
    if (cut.length < 3) return [];
    return [
      {
        light,
        points: cut.map(({ x, y, z }) => ({
          x: size.width / 2 + (focal * x) / z,
          y: size.height / 2 - (focal * y) / z,
        })),
      },
    ];
  };
  const { corners } = result.geometry;
  const ceiling = ceilingOf(result.geometry);
  const elements = elementsOf(result);
  const far = (points: Point3[]) =>
    Math.hypot(
      points.reduce((sum, p) => sum + p.x, 0) / points.length - eye.x,
      points.reduce((sum, p) => sum + p.y, 0) / points.length - eye.y,
      points.reduce((sum, p) => sum + p.z, 0) / points.length - eye.z,
    );
  const facesEye = (face: Point3[], centre: Point3): boolean => {
    const [p, q, r] = face as [Point3, Point3, Point3];
    const [u, v] = [
      { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z },
      { x: r.x - p.x, y: r.y - p.y, z: r.z - p.z },
    ];
    const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    const side = (point: Point3) =>
      n.x * (point.x - p.x) + n.y * (point.y - p.y) + n.z * (point.z - p.z);
    return side(eye) * side(centre) < 0;
  };
  // A person inside sees the wall only from the room, which is on its right.
  const walls = elements
    .filter(({ kind, longest: { a, b } }) => {
      const inner = (b.y - a.y) * (eye.x - a.x) - (b.x - a.x) * (eye.y - a.y);
      return kind === "wall" && inner > 0;
    })
    .sort((a, b) => far(b.vertices) - far(a.vertices));
  const shown = new Set(walls.map(({ id }) => id));
  return [
    ...patch(
      corners.map(({ x, y }) => ({ x, y, z: 0 })),
      0.18,
    ),
    ...patch(
      corners.map(({ x, y }) => ({ x, y, z: ceiling })),
      0.86,
    ),
    ...walls.flatMap((wall) => {
      const { a, b } = wall.longest;
      const tone = 0.5 + 0.12 * Math.abs((b.x - a.x) / wall.longest.length);
      const holes = result.geometry.openings.filter(
        (opening) => opening.wall === wall.id && shown.has(wall.id),
      );
      return [
        ...patch(wall.vertices, tone),
        ...holes.flatMap(({ id, hint }) => {
          const hole = elements.find((element) => element.id === id);
          return hole ? patch(hole.vertices, hint === "window" ? 0.95 : 0.34) : [];
        }),
      ];
    }),
    ...elements
      .filter(({ kind }) => kind === "box")
      .sort((a, b) => far(b.vertices) - far(a.vertices))
      .flatMap((box) => {
        const middle = {
          x: box.vertices.reduce((sum, p) => sum + p.x, 0) / 8,
          y: box.vertices.reduce((sum, p) => sum + p.y, 0) / 8,
          z: box.vertices.reduce((sum, p) => sum + p.z, 0) / 8,
        };
        return [...box.faces, [0, 1, 2, 3]].flatMap((face, i) => {
          const points = face.map((k) => box.vertices[k] as Point3);
          return facesEye(points, middle)
            ? patch(points, [0.68, 0.74, 0.6, 0.72, 0.82, 0.3][i] as number)
            : [];
        });
      }),
  ];
}
