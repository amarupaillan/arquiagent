import type { Opening, Wall } from "@arquiagent/ops-schema";
import { COLD_LEAF_MM, hingeEnd, SLIDING_LAP_MM, STRIP_MM } from "@arquiagent/plan-core";

import { askedCount } from "./equipment/kit.ts";

export interface Block {
  s0: number;
  s1: number;
  k0: number;
  k1: number;
  z0: number;
  z1: number;
}
/** `on`: the part that carries this one. */
type Draw<T> = (name: string, look: string, block: Block, on?: string) => T;

const FRAME = 40;
const PROUD = 5;
const LEAF = 40;
const GAP = 3;
/** A leaf outside of the wall never touches it. */
const OFF = 5;

/**
 * Doors that are not the usual hinged one. `s` runs along the wall, `k` across it and `z` up. They
 * are drawn closed. Undefined: draw it as a hinged door.
 */
export function doorParts<T>(
  o: Opening,
  cut: Pick<Block, "s0" | "s1" | "z0" | "z1">,
  wall: Pick<Wall, "a" | "b" | "thickness">,
  part: Draw<T>,
): T[] | undefined {
  if (o.leaf === undefined || o.leaf === "hinged") return undefined;
  const { s0, s1, z0, z1 } = cut;
  const half = wall.thickness / 2;
  const middle = (s0 + s1) / 2;
  const double = o.swing === "double";
  const right = o.swing === "right";
  const atEnd = hingeEnd(o) === "end";
  /** From the face of the wall it is on, outwards. */
  const out = (from: number, to: number): { k0: number; k1: number } =>
    right ? { k0: -half - to, k1: -half - from } : { k0: half + from, k1: half + to };
  const threshold = part("threshold", "steel", {
    s0,
    s1,
    k0: -half,
    k1: half,
    z0: z0 - 20,
    z1: z0 + 2,
  });
  const names = (i: number): string => (double ? `_${i + 1}` : "");
  const lockZ = Math.min(z0 + 1000, (z0 + z1) / 2);

  if (o.leaf === "strip") {
    const usual = Math.max(3, Math.round((s1 - s0) / STRIP_MM));
    const count = askedCount(o.component, "strip") ?? usual;
    const each = (s1 - s0) / count;
    return [
      threshold,
      part("rail", "steel", { s0, s1, k0: -25, k1: 25, z0: z1 - FRAME, z1 }),
      ...Array.from({ length: count }, (_, i) => {
        // One in front, one behind, and each over the next.
        const k = i % 2 === 0 ? { k0: 2, k1: 5 } : { k0: -5, k1: -2 };
        const lap = 0.15 * each;
        return part(`strip_${i + 1}`, "glass", {
          s0: Math.max(s0, s0 + i * each - lap),
          s1: Math.min(s1, s0 + (i + 1) * each + lap),
          ...k,
          z0: z0 + 15,
          z1: z1 - FRAME,
        });
      }),
    ];
  }

  if (o.leaf === "sliding") {
    const lap = SLIDING_LAP_MM;
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    const width = s1 - s0;
    const leaves = double
      ? [
          { s0: s0 - lap, s1: middle - 1.5, lock: middle - 80 },
          { s0: middle + 1.5, s1: s1 + lap, lock: middle + 80 },
        ]
      : [{ s0: s0 - lap, s1: s1 + lap, lock: atEnd ? s0 + 30 : s1 - 30 }];
    const run = double ? width / 2 : width;
    // The rail goes as far as the leaf runs, but never past the wall.
    const rail = {
      s0: Math.max(0, double || !atEnd ? s0 - run : s0 - lap),
      s1: Math.min(length, double || atEnd ? s1 + run : s1 + lap),
    };
    return [
      threshold,
      part("rail", "steel_dark", { ...rail, ...out(OFF, OFF + LEAF + 10), z0: z1, z1: z1 + 50 }),
      ...leaves.flatMap((leaf, i) => [
        part(`leaf${names(i)}`, "door", {
          s0: leaf.s0,
          s1: leaf.s1,
          ...out(OFF, OFF + LEAF),
          z0: z0 + 10,
          z1: z1 - 2,
        }),
        part(
          `grip${names(i)}`,
          "steel",
          {
            s0: leaf.lock - 12,
            s1: leaf.lock + 12,
            ...out(OFF + LEAF, OFF + LEAF + 30),
            z0: lockZ - 150,
            z1: lockZ + 150,
          },
          `leaf${names(i)}`,
        ),
      ]),
    ];
  }

  const jamb = { k0: -half - PROUD, k1: half + PROUD };
  const frame = (look: string): T[] => [
    part("frame_start", look, { s0, s1: s0 + FRAME, ...jamb, z0, z1 }),
    part("frame_end", look, { s0: s1 - FRAME, s1, ...jamb, z0, z1 }),
    part("frame_top", look, { s0: s0 + FRAME, s1: s1 - FRAME, ...jamb, z0: z1 - FRAME, z1 }),
  ];

  if (o.leaf === "swing") {
    const inner = { s0: s0 + FRAME + GAP, s1: s1 - FRAME - GAP, z0: z0 + 10, z1: z1 - FRAME - GAP };
    const leaves = double
      ? [
          { s0: inner.s0, s1: middle - 1.5 },
          { s0: middle + 1.5, s1: inner.s1 },
        ]
      : [{ s0: inner.s0, s1: inner.s1 }];
    const tall = inner.z1 - inner.z0;
    return [
      threshold,
      ...frame("window_frame"),
      ...leaves.flatMap((leaf, i) => {
        const wide = leaf.s1 - leaf.s0;
        const inset = { s0: leaf.s0 + 0.2 * wide, s1: leaf.s1 - 0.2 * wide };
        const window = { ...inset, z0: inner.z0 + 0.65 * tall, z1: inner.z0 + 0.88 * tall };
        const kick = {
          s0: leaf.s0 + 5,
          s1: leaf.s1 - 5,
          z0: inner.z0 + 5,
          z1: inner.z0 + 0.18 * tall,
        };
        const faces = [
          ["left", { k0: LEAF / 2, k1: LEAF / 2 + 2 }],
          ["right", { k0: -LEAF / 2 - 2, k1: -LEAF / 2 }],
        ] as const;
        return [
          part(`leaf${names(i)}`, "door", {
            ...leaf,
            k0: -LEAF / 2,
            k1: LEAF / 2,
            z0: inner.z0,
            z1: inner.z1,
          }),
          ...faces.flatMap(([side, k]) => [
            part(`glass_${side}${names(i)}`, "glass", { ...window, ...k }, `leaf${names(i)}`),
            part(`kick_${side}${names(i)}`, "steel", { ...kick, ...k }, `leaf${names(i)}`),
          ]),
        ];
      }),
    ];
  }

  // Cold room: a thick leaf that closes over the wall, not inside of it.
  const lap = SLIDING_LAP_MM;
  const from = PROUD + GAP;
  const leaves = double
    ? [
        { s0: s0 - lap, s1: middle - 1.5, lock: middle - 60, hinge: s0 - lap + 40 },
        { s0: middle + 1.5, s1: s1 + lap, lock: middle + 60, hinge: s1 + lap - 40 },
      ]
    : [
        {
          s0: s0 - lap,
          s1: s1 + lap,
          lock: atEnd ? s0 : s1,
          hinge: atEnd ? s1 + lap - 40 : s0 - lap + 40,
        },
      ];
  const outer = from + COLD_LEAF_MM;
  return [
    threshold,
    ...frame("steel"),
    ...leaves.flatMap((leaf, i) => [
      part(`leaf${names(i)}`, "white_appliance", {
        s0: leaf.s0,
        s1: leaf.s1,
        ...out(from, outer),
        z0: z0 + 10,
        z1: z1 - 2,
      }),
      part(
        `grip${names(i)}`,
        "steel_dark",
        {
          s0: leaf.lock - 20,
          s1: leaf.lock + 20,
          ...out(outer, outer + 40),
          z0: lockZ - 120,
          z1: lockZ + 120,
        },
        `leaf${names(i)}`,
      ),
      ...[0.15, 0.8].map((share, j) =>
        part(
          `hinge_${2 * i + j + 1}`,
          "steel_dark",
          {
            s0: leaf.hinge - 40,
            s1: leaf.hinge + 40,
            ...out(outer, outer + 15),
            z0: z0 + share * (z1 - z0) - 60,
            z1: z0 + share * (z1 - z0) + 60,
          },
          `leaf${names(i)}`,
        ),
      ),
    ]),
  ];
}

/** From one face of the leaf to the other, `k` with the leaf on the left side of the wall. */
export function leafDepth(leaf: Opening["leaf"], half: number): readonly [number, number] {
  switch (leaf) {
    case "swing":
      return [-LEAF / 2, LEAF / 2];
    case "strip":
      return [-5, 5];
    case "sliding":
      return [half + OFF, half + OFF + LEAF];
    case "cold_room":
      return [half + PROUD + GAP, half + PROUD + GAP + COLD_LEAF_MM];
    default:
      return [half - LEAF, half];
  }
}
