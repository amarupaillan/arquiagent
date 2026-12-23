import { meshSolid } from "./mesh.ts";
import { insidePolygon, segmentDistance } from "./polygon.ts";
import { heightAt } from "./profile.ts";
import type { SpaceInfo } from "./solids.ts";
import type { Solid, Vec2 } from "./types.ts";

/**
 * Light for a picture of the plan: daylight through what is open to the outside, and panels in the
 * ceilings where nobody has put a lamp (see `lamps.ts`). Nobody has said where north is either. In
 * glTF axes and metres, like the patches.
 */
type Rgb = readonly [number, number, number];
type Xyz = readonly [number, number, number];

/** Parallelogram given by its centre and its two full edges. */
export interface LightRect {
  readonly center: Xyz;
  readonly u: Xyz;
  readonly v: Xyz;
}

/** Shines only towards `u` x `v`. */
export interface CeilingPanel extends LightRect {
  readonly space: string;
  readonly radiance: Rgb;
}

/** `direction` goes from the scene towards the sun. */
export interface SunLight {
  readonly direction: Xyz;
  readonly irradiance: Rgb;
  readonly radius_deg: number;
}

/** Side of a ceiling panel and the distance between two of them, mm. */
const PANEL = 600;
const APART = 2000;
/** More lights only add noise. The space of the camera goes first. */
const MOST_PANELS = 16;
const WARM: Rgb = [10.4, 10, 9.3];

const metres = (p: Vec2 & { readonly z: number }): Xyz => [p.x / 1000, p.z / 1000, p.y / 1000];

export interface Hole {
  readonly rect: LightRect;
  readonly out: Vec2;
  readonly area: number;
}

/** Windows and passes that look outside: one side is a space and the other is none. */
export function outsideHoles(solids: readonly Solid[], spaces: readonly SpaceInfo[]): Hole[] {
  // A closed door lets no light in, and neither does whatever fills the hole without being glass.
  const shut = new Set(solids.filter((s) => /\/leaf/.test(s.id)).map((s) => s.entity));
  const indoors = (p: Vec2): boolean => spaces.some((s) => insidePolygon(p, s.inside));
  return solids.flatMap(({ shape }): Hole[] => {
    if (shape.kind !== "prism" || shape.axis === undefined) return [];
    const { a, b, thickness } = shape.axis;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    return (shape.cuts ?? []).flatMap((cut): Hole[] => {
      if (shut.has(cut.id)) return [];
      const s = (cut.s0 + cut.s1) / 2;
      const middle = { x: a.x + dir.x * s, y: a.y + dir.y * s };
      const beside = (d: number): Vec2 => ({ x: middle.x - dir.y * d, y: middle.y + dir.x * d });
      const reach = thickness / 2 + 100;
      const [one, other] = [indoors(beside(reach)), indoors(beside(-reach))];
      if (one === other) return [];
      const [w, h] = [cut.s1 - cut.s0, cut.z1 - cut.z0];
      return [
        {
          rect: {
            center: metres({ ...middle, z: (cut.z0 + cut.z1) / 2 }),
            u: [(dir.x * w) / 1000, 0, (dir.y * w) / 1000],
            v: [0, h / 1000, 0],
          },
          out: one ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x },
          area: w * h,
        },
      ];
    });
  });
}

/** Mid-morning sun, coming in sideways through the biggest hole. */
export function sunThrough(holes: readonly Hole[]): SunLight | undefined {
  const biggest = [...holes].sort((p, q) => q.area - p.area)[0];
  if (biggest === undefined) return undefined;
  const { x, y } = biggest.out;
  const aside = 0.55;
  const direction: Xyz = [x - y * aside, 0.95, y + x * aside];
  return { direction, irradiance: [17, 15.4, 12.6], radius_deg: 0.5 };
}

/** A grid of panels under each ceiling, away from the walls, hoods, ducts and soffits. */
export function ceilingPanels(
  solids: readonly Solid[],
  spaces: readonly SpaceInfo[],
  eye: Vec2,
): CeilingPanel[] {
  const obstacles = solids
    .filter((s) => ["equipment", "element", "soffit"].includes(s.entity_type))
    .map(boxOf);
  const ceilings = solids.filter((s) => s.entity_type === "ceiling");
  const here = (s: SpaceInfo): number => (insidePolygon(eye, s.inside) ? 0 : 1);
  return [...spaces]
    .sort((p, q) => here(p) - here(q))
    .flatMap((space) => {
      const hung = (p: Vec2, half: number): number | undefined => {
        const heights = [
          p,
          ...[-half, half].flatMap((x) => [-half, half].map((y) => ({ x: p.x + x, y: p.y + y }))),
        ].map((q) => seenFrom(ceilings, q) ?? space.floor_z + space.height);
        const [low, high] = [Math.min(...heights), Math.max(...heights)];
        // Not across the step between two ceilings.
        return high - low > half ? undefined : low - 15;
      };
      const free = (p: Vec2, half: number, z = hung(p, half)): boolean =>
        z !== undefined &&
        insidePolygon(p, space.inside) &&
        space.inside.every((from, i) => {
          const to = space.inside[(i + 1) % space.inside.length] as Vec2;
          return segmentDistance(p, from, to) > half * Math.SQRT2;
        }) &&
        !obstacles.some(
          (o) =>
            o.z1 > z - 300 &&
            p.x > o.x0 - half &&
            p.x < o.x1 + half &&
            p.y > o.y0 - half &&
            p.y < o.y1 + half,
        );
      const spots = [PANEL, PANEL / 2, PANEL / 4].map((size) => ({
        size,
        at: grid(space.inside).filter((p) => free(p, size / 2)),
      }));
      const { size, at } = spots.find((s) => s.at.length > 0) ?? { size: 0, at: [] };
      const side = size / 1000;
      return at.map((p): CeilingPanel => ({
        space: space.id,
        center: metres({ ...p, z: hung(p, size / 2) as number }),
        u: [side, 0, 0],
        v: [0, 0, side],
        radiance: WARM,
      }));
    })
    .slice(0, MOST_PANELS);
}

/** Underside of the ceiling that is seen from under a point: the lowest one there. */
export function seenFrom(ceilings: readonly Solid[], p: Vec2): number | undefined {
  const heights = ceilings.flatMap(({ shape }) =>
    shape.kind === "prism" && insidePolygon(p, shape.footprint)
      ? [shape.bottom === undefined ? shape.z0 : heightAt(shape.bottom, p)]
      : [],
  );
  return heights.length === 0 ? undefined : Math.min(...heights);
}

/** Points about `APART` from each other, centred in the outline. */
function grid(outline: readonly Vec2[]): Vec2[] {
  const along = (values: readonly number[]): number[] => {
    const [from, to] = [Math.min(...values), Math.max(...values)];
    const count = Math.max(1, Math.round((to - from) / APART));
    return Array.from({ length: count }, (_, i) => from + ((to - from) * (i + 0.5)) / count);
  };
  const ys = along(outline.map((p) => p.y));
  return along(outline.map((p) => p.x)).flatMap((x) => ys.map((y) => ({ x, y })));
}

function boxOf(solid: Solid): { x0: number; x1: number; y0: number; y1: number; z1: number } {
  const { positions } = meshSolid(solid);
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z1: -Infinity };
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]] as [
      number,
      number,
      number,
    ];
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
    box.z1 = Math.max(box.z1, z);
  }
  return box;
}
