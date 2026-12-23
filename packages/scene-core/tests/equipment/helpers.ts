import type { Equipment } from "@arquiagent/ops-schema";
import type { Shape, Vec3 } from "../../src/types.ts";

export const LABELS = {
  range: "cocina 6 quemadores",
  hood: "campana mural",
  sink: "lavafondos 2 tazas",
  hand_sink: "lavamanos",
  refrigerator: "refrigerador 2 puertas",
  freezer: "congelador",
  counter: "mesón de trabajo",
  refrigerated_counter: "mesa refrigerada",
  combi_oven: "horno combi",
  convection_oven: "horno convección",
  fryer: "freidora",
  griddle: "plancha",
  grill: "parrilla",
  dishwasher: "lavavajillas de capota",
  wall_shelf: "repisa mural",
  shelving: "estantería",
  display_case: "vitrina",
  ice_machine: "máquina de hielo",
  mixer: "amasadora",
  salamander: "salamandra",
  bain_marie: "baño maría",
  tray_trolley: "carro bandejero",
  bin: "basurero",
  blast_chiller: "abatidor",
  water_softener: "ablandador de agua",
  water_filter: "filtro de agua",
  wire_wall_shelf: "repisa de rejilla",
  wire_shelving: "estantería de rejilla",
  unknown: "caja",
} as const;

export const equipment = (label: string, over: Partial<Equipment> = {}): Equipment => ({
  id: "e1",
  label,
  footprint: { w: 1200, d: 800 },
  position: { x: 0, y: 0 },
  rotation: 0,
  provisional: true,
  ...over,
});

/** Corner points of a shape; a tube gives the corners of its box in the frame of the piece. */
export function points(shape: Shape): Vec3[] {
  if (shape.kind === "group") return shape.shapes.flatMap(points);
  if (shape.kind === "prism") {
    return shape.footprint.flatMap((p) => [
      { ...p, z: shape.z0 },
      { ...p, z: shape.z1 },
    ]);
  }
  if (shape.kind === "extrusion") {
    const { from, to } = shape;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    // On a page with y down, the right hand of (dx, dy) is (-dy, dx).
    const right = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
    return [from, to].flatMap((end) =>
      shape.section.map(({ s, z }) => ({
        x: end.x + right.x * s,
        y: end.y + right.y * s,
        z: end.z + z,
      })),
    );
  }
  throw new Error("tube: use localPoints");
}

/** The same points seen from the piece: origin at its centre on the floor, front to +y. */
export function localPoints(shape: Shape, eq: Equipment): Vec3[] {
  const t = (eq.rotation * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const back = (p: Vec3): Vec3 => {
    const x = p.x - eq.position.x;
    const y = p.y - eq.position.y;
    return { x: x * cos + y * sin, y: -x * sin + y * cos, z: p.z };
  };
  if (shape.kind === "group") return shape.shapes.flatMap((s) => localPoints(s, eq));
  if (shape.kind !== "tube") return points(shape).map(back);
  const a = back(shape.from);
  const b = back(shape.to);
  const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const reach = (d: number, r: number) => r * Math.sqrt(Math.max(0, 1 - (d / length) ** 2));
  return [
    { p: a, r: shape.r0 },
    { p: b, r: shape.r1 },
  ].flatMap(({ p, r }) => {
    const rx = reach(b.x - a.x, r);
    const ry = reach(b.y - a.y, r);
    const rz = reach(b.z - a.z, r);
    return [-1, 1].flatMap((i) =>
      [-1, 1].flatMap((j) =>
        [-1, 1].map((k) => ({ x: p.x + i * rx, y: p.y + j * ry, z: p.z + k * rz })),
      ),
    );
  });
}

export function bounds(pts: readonly Vec3[]) {
  const range = (pick: (p: Vec3) => number) =>
    [Math.min(...pts.map(pick)), Math.max(...pts.map(pick))] as const;
  return { x: range((p) => p.x), y: range((p) => p.y), z: range((p) => p.z) };
}

/** Do two convex parts share volume? Axes: x, y, z and the slopes of the dragged sections. */
export function overlap(
  a: { shape: Shape; pts: Vec3[] },
  b: { shape: Shape; pts: Vec3[] },
  eps = 1e-3,
) {
  const axes: Vec3[] = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ];
  for (const { shape } of [a, b]) {
    if (shape.kind !== "extrusion") continue;
    shape.section.forEach((p, i) => {
      const q = shape.section[(i + 1) % shape.section.length]!;
      const length = Math.hypot(q.s - p.s, q.z - p.z);
      axes.push({ x: 0, y: (q.z - p.z) / length, z: -(q.s - p.s) / length });
    });
  }
  return axes.every((n) => {
    const on = (p: Vec3) => p.x * n.x + p.y * n.y + p.z * n.z;
    const pa = a.pts.map(on);
    const pb = b.pts.map(on);
    return (
      Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)) > eps
    );
  });
}
