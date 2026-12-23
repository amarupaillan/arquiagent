import type { Luminaire, Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { shortHash } from "./hash.ts";
import { ceilingPanels, type LightRect, seenFrom } from "./lighting.ts";
import { insidePolygon } from "./polygon.ts";
import type { SpaceInfo } from "./solids.ts";
import type { Shape, Solid, Vec2, Vec3 } from "./types.ts";

/**
 * The lamps of the plan, and the ones that are supposed where nobody has put any. The live view, the
 * quick photo and the realistic render light the room with this same list.
 */
export type LampKind = Luminaire["kind"];

export interface Lamp {
  /** Id of the lamp in the plan. Without it, it is supposed: nobody has put it. */
  readonly id?: string;
  /** Space it lights. */
  readonly space?: string;
  readonly kind: LampKind;
  /** Centre of its underside, mm. */
  readonly at: Vec3;
  readonly size: { readonly w: number; readonly d: number };
  readonly rotation: number;
  readonly kelvin: number;
  /** 0: it is off. */
  readonly lumens: number;
  /** Where a pendant hangs from, mm. */
  readonly from: number;
}

/** What each kind measures, gives and looks like when nobody says otherwise. */
export const LAMP_KINDS: Readonly<
  Record<
    LampKind,
    {
      readonly name: string;
      readonly size: { readonly w: number; readonly d: number };
      readonly lumens: number;
      readonly kelvin: number;
      readonly round: boolean;
      /** Opening of its light, degrees: 180 spreads all over. */
      readonly spread_deg: number;
      /** How far its underside is from the ceiling, mm. */
      readonly below: number;
    }
  >
> = {
  panel: {
    name: "Panel de cielo",
    size: { w: 600, d: 600 },
    lumens: 4000,
    kelvin: 4000,
    round: false,
    spread_deg: 170,
    below: 12,
  },
  downlight: {
    name: "Foco embutido",
    size: { w: 200, d: 200 },
    lumens: 1800,
    kelvin: 4000,
    round: true,
    spread_deg: 100,
    below: 8,
  },
  linear: {
    name: "Tubo LED",
    size: { w: 1200, d: 100 },
    lumens: 4000,
    kelvin: 4000,
    round: false,
    spread_deg: 180,
    below: 60,
  },
  pendant: {
    name: "Lámpara colgante",
    size: { w: 350, d: 350 },
    lumens: 1200,
    kelvin: 3000,
    round: true,
    spread_deg: 150,
    below: 900,
  },
};

/** The lowest a hanging lamp is left on its own: over the head of who passes under it, mm. */
const OVER_HEAD = 1900;

/** The lamps the person put. What they measure from is the ceiling and the floor of their place. */
export function ownLamps(
  plan: Pick<PlanDoc, "lights" | "level">,
  ceilings: readonly Solid[],
  spaces: readonly Pick<SpaceInfo, "id" | "inside" | "floor_z">[],
): Lamp[] {
  return Object.values(plan.lights ?? {})
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    .map((light): Lamp => {
      const usual = LAMP_KINDS[light.kind];
      const size = light.size ?? usual.size;
      const rotation = light.rotation ?? 0;
      const space = spaces.find((s) => insidePolygon(light.position, s.inside));
      const floor = space?.floor_z ?? 0;
      const lowest = [light.position, ...cornersOf(light.position, size, rotation)].flatMap(
        (p) => seenFrom(ceilings, p) ?? [],
      );
      const from = lowest.length > 0 ? Math.min(...lowest) : (plan.level.ceiling_h ?? 2400) + floor;
      const hung =
        light.kind === "pendant"
          ? Math.min(from - 100, Math.max(floor + OVER_HEAD, from - usual.below))
          : from - usual.below;
      return {
        id: light.id,
        ...(space === undefined ? {} : { space: space.id }),
        kind: light.kind,
        at: { ...light.position, z: light.z === undefined ? hung : floor + light.z },
        size,
        rotation,
        kelvin: light.kelvin,
        lumens: light.off ? 0 : (light.lumens ?? usual.lumens),
        from,
      };
    });
}

/**
 * Every lamp that lights the plan. A space with a lamp of its own, even off, has no supposed ones:
 * what the person decided is what there is.
 */
export function placedLamps(
  plan: Pick<PlanDoc, "lights" | "level">,
  solids: readonly Solid[],
  spaces: readonly SpaceInfo[],
  eye: Vec2,
): Lamp[] {
  const own = ownLamps(
    plan,
    solids.filter((s) => s.entity_type === "ceiling"),
    spaces,
  );
  const decided = new Set(own.map((lamp) => lamp.space));
  const usual = LAMP_KINDS.panel;
  const supposed = ceilingPanels(
    solids,
    spaces.filter((s) => !decided.has(s.id)),
    eye,
  ).map((panel): Lamp => {
    const [x, z, y] = panel.center;
    const side = Math.round(panel.u[0] * 1000);
    return {
      space: panel.space,
      kind: "panel",
      at: { x: Math.round(x * 1000), y: Math.round(y * 1000), z: Math.round(z * 1000) },
      size: { w: side, d: side },
      rotation: 0,
      kelvin: usual.kelvin,
      // A smaller panel shines the same, so it gives less.
      lumens: Math.round(usual.lumens * (side / usual.size.w) ** 2),
      from: Math.round(z * 1000) + 15,
    };
  });
  return [...own, ...supposed];
}

/** The supposed lamps of one space, as changes of the plan: from there the person moves them. */
export function suggestLights(
  plan: PlanDoc,
  solids: readonly Solid[],
  spaces: readonly SpaceInfo[],
  space: string,
): Op[] {
  const here = spaces.filter((s) => s.id === space);
  const eye = here[0]?.inside[0];
  if (eye === undefined) return [];
  return placedLamps({ level: plan.level }, solids, here, eye).map((lamp) => ({
    op: "light.add",
    kind: lamp.kind,
    position: { x: lamp.at.x, y: lamp.at.y },
    kelvin: lamp.kelvin,
    ...(lamp.size.w === LAMP_KINDS.panel.size.w ? {} : { size: lamp.size, lumens: lamp.lumens }),
  }));
}

// --- Light ---------------------------------------------------------------------------------------

/** White of the photo: something lit with 4500 K looks neutral, 3000 K warm and 6500 K cold. */
const WHITE = 4500;

/** Candelas per square metre in one unit of light: the sky of the patio is about 2500 cd/m². */
export const UNIT_NITS = 354;

/** Colour of a lamp, linear sRGB, as bright as white. */
export function lampColour(kelvin: number): readonly [number, number, number] {
  const [r, g, b] = blackBody(kelvin);
  const [wr, wg, wb] = blackBody(WHITE);
  const seen = [r / wr, g / wg, b / wb] as const;
  const bright = 0.2126 * seen[0] + 0.7152 * seen[1] + 0.0722 * seen[2];
  return [seen[0] / bright, seen[1] / bright, seen[2] / bright];
}

/** Kim et al., 2002: the colour of something so hot, from 1667 K to 25000 K. */
function blackBody(kelvin: number): readonly [number, number, number] {
  const t = Math.min(25_000, Math.max(1667, kelvin));
  const x =
    t <= 4000
      ? -0.2661239e9 / t ** 3 - 0.2343589e6 / t ** 2 + 0.8776956e3 / t + 0.17991
      : -3.0258469e9 / t ** 3 + 2.1070379e6 / t ** 2 + 0.2226347e3 / t + 0.24039;
  const y =
    t <= 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
      : t <= 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  const [X, Z] = [x / y, (1 - x - y) / y];
  return [
    Math.max(0.01, 3.2404542 * X - 1.5371385 - 0.4985314 * Z),
    Math.max(0.01, -0.969266 * X + 1.8760108 + 0.041556 * Z),
    Math.max(0.01, 0.0556434 * X - 0.2040259 + 1.0572252 * Z),
  ];
}

/** Square metres of the side that shines. */
export const lampArea = ({ size, kind }: Pick<Lamp, "size" | "kind">): number =>
  ((size.w * size.d) / 1e6) * (LAMP_KINDS[kind].round ? Math.PI / 4 : 1);

/** How much its side shines, in the units of the studio. */
export function lampRadiance(lamp: Lamp): readonly [number, number, number] {
  const shine = lamp.lumens / (Math.PI * lampArea(lamp)) / UNIT_NITS;
  const [r, g, b] = lampColour(lamp.kelvin);
  return [r * shine, g * shine, b * shine];
}

// --- Shape ---------------------------------------------------------------------------------------

/** Ends the name of the part of a lamp that shines. */
export const GLOW = "/glow";

/** The lamp as solids: its body and the side that shines. */
export function lampSolids(lamp: Lamp, name = lamp.id ?? "lamp"): Solid[] {
  const { at, size, kind } = lamp;
  const part = (suffix: string, look: string, shape: Shape): Solid => ({
    id: `${name}${suffix}`,
    entity: name,
    entity_type: "light",
    state: "new",
    shape,
    look,
    assumed: false,
    hash: shortHash({ shape, kelvin: lamp.kelvin, on: lamp.lumens > 0 }),
  });
  const slab = (inset: number, z0: number, z1: number): Shape => ({
    kind: "prism",
    footprint: cornersOf(at, { w: size.w - inset * 2, d: size.d - inset * 2 }, lamp.rotation),
    edge_faces: ["side", "side", "side", "side"],
    z0,
    z1,
  });
  const disc = (r0: number, r1: number, z0: number, z1: number): Shape => ({
    kind: "tube",
    from: { ...at, z: z0 },
    to: { ...at, z: z1 },
    r0,
    r1,
  });
  const r = size.w / 2;
  const { z } = at;
  if (kind === "pendant") {
    const height = Math.max(20, Math.min(size.w * 0.6, lamp.from - z - 5));
    return [
      part("/body", "lamp_dark", disc(r, r * 0.2, z + 2, z + height)),
      ...(lamp.from - z - height > 5
        ? [part("/cable", "lamp_dark", disc(4, 4, z + height, lamp.from))]
        : []),
      part(GLOW, "lamp_glow", disc(r * 0.85, r * 0.85, z, z + 2)),
    ];
  }
  if (kind === "downlight") {
    return [
      part("/body", "lamp", disc(r, r, z + 2, z + 7)),
      part(GLOW, "lamp_glow", disc(r * 0.85, r * 0.85, z, z + 2)),
    ];
  }
  const inset = Math.min(12, Math.min(size.w, size.d) / 6);
  return [
    part("/body", "lamp", slab(0, z + 2, z + LAMP_KINDS[kind].below - 1)),
    part(GLOW, "lamp_glow", slab(inset, z, z + 2)),
  ];
}

/** The side that shines, in glTF axes and metres. `u` x `v` looks down. */
export function lampRect(lamp: Lamp): LightRect {
  const angle = (lamp.rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [w, d] = [lamp.size.w / 1000, lamp.size.d / 1000];
  return {
    center: [lamp.at.x / 1000, lamp.at.z / 1000, lamp.at.y / 1000],
    u: [c * w, 0, s * w],
    v: [-s * d, 0, c * d],
  };
}

function cornersOf(at: Vec2, size: { w: number; d: number }, rotation: number): Vec2[] {
  const angle = (rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([i, j]) => {
    const [x, y] = [((i as number) * size.w) / 2, ((j as number) * size.d) / 2];
    return { x: at.x + c * x - s * y, y: at.y + s * x + c * y };
  });
}
