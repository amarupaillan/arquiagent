import type { Point3, ScanGeometry } from "@arquiagent/scan-contract";
import type { ScanResult } from "./room.ts";

export type Kind = "wall" | "opening" | "box";

/** A thing of the scan that can be named, drawn alone, touched and measured. */
export interface Element {
  id: string;
  kind: Kind;
  /** With its article, as the app says it: "el muro F", "el mesón". */
  label: string;
  /** false: nobody knows yet what this box is. */
  named: boolean;
  vertices: Point3[];
  /** Pairs of vertices. */
  edges: [number, number][];
  /** Vertices of each face, in order. */
  faces: number[][];
  /** Its whole length, from end to end. */
  longest: { a: Point3; b: Point3; length: number };
  /** How badly the distance between two of its corners may be placed, in scan units. */
  sigma: number;
}

/** When the ceiling was not seen, walls are drawn this part of the longest wall. */
const UNSEEN_CEILING = 0.5;

const letterOf = (i: number): string =>
  i < 26 ? String.fromCharCode(65 + i) : `${letterOf(Math.floor(i / 26) - 1)}${letterOf(i % 26)}`;

const distance = (a: Point3, b: Point3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

type Shape = Pick<Element, "vertices" | "edges" | "faces" | "longest">;

/** A flat rectangle standing between two points of the floor. */
function standing(a: Point3, b: Point3, height: number): Shape {
  const up = (p: Point3) => ({ ...p, z: p.z + height });
  return {
    vertices: [a, b, up(b), up(a)],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ],
    faces: [[0, 1, 2, 3]],
    longest: { a, b, length: distance(a, b) },
  };
}

export function ceilingOf({ ceiling, corners }: ScanGeometry): number {
  if (ceiling) return ceiling.height;
  const longest = corners.reduce((max, corner, i) => {
    const next = corners[(i + 1) % corners.length] as typeof corner;
    return Math.max(max, Math.hypot(next.x - corner.x, next.y - corner.y));
  }, 0);
  return longest * UNSEEN_CEILING;
}

/** Walls first, then doors and windows, then the rest, in the order of the geometry. */
export function elementsOf({ geometry, names }: Pick<ScanResult, "geometry" | "names">): Element[] {
  const { corners, walls, openings, boxes } = geometry;
  const ceiling = ceilingOf(geometry);
  const ends = new Map(
    walls.map((wall, i) => {
      const from = corners[i] as (typeof corners)[number];
      const to = corners[(i + 1) % corners.length] as (typeof corners)[number];
      return [wall.id, { from, to }] as const;
    }),
  );
  const count = { P: 0, V: 0, S: 0 };
  return [
    ...walls.map(({ id }, i): Element => {
      const { from, to } = ends.get(id) as NonNullable<ReturnType<typeof ends.get>>;
      return {
        id,
        kind: "wall",
        label: `el muro ${letterOf(i)}`,
        named: true,
        // The corners themselves, not points near them: only so does a laser verify the wall.
        ...standing({ x: from.x, y: from.y, z: 0 }, { x: to.x, y: to.y, z: 0 }, ceiling),
        sigma: Math.hypot(from.sigma, to.sigma),
      };
    }),
    ...openings.map(({ id, wall, offset, width, bottom, height, hint, sigma }): Element => {
      const { from, to } = ends.get(wall) as NonNullable<ReturnType<typeof ends.get>>;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const at = (along: number): Point3 => ({
        x: from.x + ((to.x - from.x) * along) / length,
        y: from.y + ((to.y - from.y) * along) / length,
        z: bottom,
      });
      const type = hint === "door" ? "P" : hint === "window" || bottom > 0 ? "V" : "S";
      const name = { P: "la puerta P", V: "la ventana V", S: "el paso S" }[type];
      return {
        id,
        kind: "opening",
        label: `${name}${++count[type]}`,
        named: true,
        ...standing(at(offset), at(offset + width), height),
        sigma: Math.max(sigma, 1e-6),
      };
    }),
    ...boxes.map(({ id, center, width, depth, height, angle, sigma }): Element => {
      const turn = (angle * Math.PI) / 180;
      const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
      // Towards its front: at 0 it looks to -y.
      const [fx, fy] = [uy, -ux];
      const at = (w: number, d: number, z: number): Point3 => ({
        x: center.x + (ux * w * width) / 2 + (fx * d * depth) / 2,
        y: center.y + (uy * w * width) / 2 + (fy * d * depth) / 2,
        z,
      });
      const [low, top] = [center.z, center.z + height];
      const ring = (z: number) => [at(-1, 1, z), at(1, 1, z), at(1, -1, z), at(-1, -1, z)];
      const vertices = [...ring(low), ...ring(top)];
      const [a, b] = width >= depth ? [4, 5] : [5, 6];
      const [p, q] = [vertices[a] as Point3, vertices[b] as Point3];
      return {
        id,
        kind: "box",
        label: names[id] ?? "el mueble",
        named: names[id] !== undefined,
        vertices,
        edges: [0, 1, 2, 3].flatMap((i): [number, number][] => [
          [i, (i + 1) % 4],
          [i + 4, ((i + 1) % 4) + 4],
          [i, i + 4],
        ]),
        faces: [
          [0, 1, 5, 4],
          [1, 2, 6, 5],
          [2, 3, 7, 6],
          [3, 0, 4, 7],
          [4, 5, 6, 7],
        ],
        longest: { a: p, b: q, length: distance(p, q) },
        sigma: Math.max(sigma, 1e-6),
      };
    }),
  ];
}

export const longestWall = (elements: readonly Element[]): Element =>
  elements
    .filter(({ kind }) => kind === "wall")
    .reduce((best, wall) => (wall.longest.length > best.longest.length ? wall : best));

/** "el mesón" as a title: "Mesón". */
export function bare(label: string): string {
  const noun = label.replace(/^(el|la|los|las) /, "");
  return noun.charAt(0).toUpperCase() + noun.slice(1);
}
