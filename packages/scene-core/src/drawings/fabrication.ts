import type { PlanDoc } from "@arquiagent/plan-contract";

import { meshSolid } from "../mesh.ts";
import type { Shape, Solid, Vec2 } from "../types.ts";
import { type Component, type ComponentPart, componentOf } from "./component.ts";
import {
  balloon,
  boundsOf,
  chain,
  clearOf,
  type Level,
  levelMarks,
  lengthText,
  spotOf,
  type Stop,
} from "./notes.ts";
import { type Eye, levelEye, look, type Seen } from "./project.ts";
import type { Balloon, Bounds, Drawing } from "./types.ts";

/** Equal parts together: a row of the list. */
export interface PartRow {
  readonly n: string;
  readonly name: string;
  readonly count: number;
  readonly size: string;
  readonly material: string;
  readonly ids: readonly string[];
}

type Face = "front" | "side" | "top";
const FACES: readonly Face[] = ["front", "side", "top"];

export interface RawComponent {
  readonly component: Component;
  readonly rows: readonly PartRow[];
  readonly seen: Readonly<Record<Face, Seen>>;
}

export function componentRaw(plan: PlanDoc, id: string): RawComponent | undefined {
  const component = componentOf(plan, id);
  if (component === undefined) return undefined;
  const solids = component.parts.map((part): Solid => ({
    id: part.id,
    entity: part.id,
    entity_type: "equipment",
    state: "new",
    shape: part.shape,
    look: "steel",
    assumed: !part.confirmed,
    hash: part.id,
  }));
  const { w, d, h } = component.size;
  const far = 1000 + Math.max(w, d, h);
  // From the front, from its left and from above, laid out as in first-angle projection.
  const eyes: Record<Face, Eye> = {
    front: levelEye({ x: 0, y: far }, { x: 0, y: -1 }),
    side: levelEye({ x: -far, y: 0 }, { x: 1, y: 0 }),
    top: {
      origin: { x: 0, y: 0, z: 2 * far },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: -1, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
    },
  };
  return {
    component,
    rows: rowsOf(component.parts),
    seen: {
      front: look(solids, eyes.front),
      side: look(solids, eyes.side),
      top: look(solids, eyes.top),
    },
  };
}

/** Same name, same measures, same material. */
function rowsOf(parts: readonly ComponentPart[]): PartRow[] {
  const rows = new Map<string, Omit<PartRow, "n" | "count" | "ids"> & { ids: string[] }>();
  for (const { id, name, shape, material, confirmed } of parts) {
    const size = `${confirmed ? "" : "≈ "}${sizeOf(shape)}`;
    const key = `${name}|${size}|${material}`;
    const row = rows.get(key) ?? { name, size, material, ids: [] };
    row.ids.push(id);
    rows.set(key, row);
  }
  return [...rows.values()].map((row, i) => ({ ...row, n: String(i + 1), count: row.ids.length }));
}

/** Longest first: how it is asked for in the workshop. */
export function sizeOf(shape: Shape): string {
  const mm = (value: number): string => lengthText(value, "mm");
  if (shape.kind === "tube") {
    const { from: p, to: q } = shape;
    return `diám. ${mm(2 * Math.max(shape.r0, shape.r1))} × ${mm(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z))}`;
  }
  const { positions } = meshSolid({ id: "part", shape });
  const sides = [0, 1, 2].map((k) => {
    let [low, high] = [Infinity, -Infinity];
    for (let i = k; i < positions.length; i += 3) {
      low = Math.min(low, positions[i] as number);
      high = Math.max(high, positions[i] as number);
    }
    return high - low;
  });
  return sides
    .sort((s, t) => t - s)
    .map(mm)
    .join(" × ");
}

const boxOf = (part: ComponentPart, face: Face): Bounds => {
  const { positions } = meshSolid(part);
  const points: Vec2[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]] as [
      number,
      number,
      number,
    ];
    points.push(face === "front" ? { x, y: -z } : face === "side" ? { x: y, y: -z } : { x, y });
  }
  return boundsOf(points);
};

/** The three views with their dimensions in millimetres, with letters `size` high on the real thing. */
export function componentViews(raw: RawComponent, size: number): Record<Face, Drawing> {
  const { component, rows, seen } = raw;
  const { w, d, h } = component.size;
  const missing = component.missing;
  const looseHeight = missing.includes("el alto");
  const looseSides = missing.includes("el ancho y el fondo");
  const options = { size, unit: "mm" as const };
  const gap = size * 2.4;
  const parts = new Map(component.parts.map((p) => [p.id, p]));

  const balloons: Record<Face, Balloon[]> = { front: [], side: [], top: [] };
  for (const row of rows) {
    // Each row is named once, where it is best seen.
    for (const face of FACES) {
      const at = row.ids
        .map((id) => {
          const box = boxOf(parts.get(id) as ComponentPart, face);
          return spotOf(seen[face], { entity: id, box }, balloons[face], size);
        })
        .find(
          (spot) =>
            spot &&
            balloons[face].every((b) => Math.hypot(b.at.x - spot.x, b.at.y - spot.y) > size * 2),
        );
      if (at === undefined) continue;
      balloons[face].push(balloon(at, row.n, size));
      break;
    }
  }

  /** Middles of the legs and posts, seen from `face`. */
  const supports = (face: "front" | "side"): Stop[] =>
    component.parts
      .filter((p) => p.name === "Pata" || p.name === "Parante")
      .map((p) => {
        const box = boxOf(p, face);
        return { at: (box.min_x + box.max_x) / 2, assumed: !p.confirmed };
      });
  const across = (face: "front" | "side", width: number, from: number) => {
    const ends = [
      { at: -width / 2, assumed: looseSides },
      { at: width / 2, assumed: looseSides },
    ];
    const middles = supports(face);
    return [
      ...(middles.length > 0
        ? chain([...ends, ...middles], { ...options, axis: "x", line: from + gap, from })
        : []),
      ...chain(ends, {
        ...options,
        axis: "x",
        line: from + gap * (middles.length > 0 ? 2.3 : 1),
        from,
      }),
    ];
  };
  const upright = (x: number) =>
    chain([{ at: 0 }, { at: -h, assumed: looseHeight }], {
      ...options,
      axis: "y",
      line: x - size * 1.4,
      from: x,
    });

  const levels = component.parts
    .filter((p) => p.shape.kind === "prism" && ["Cubierta", "Repisa", "Respaldo"].includes(p.name))
    .flatMap((p): Level[] => {
      const { z0, z1 } = p.shape as Extract<Shape, { kind: "prism" }>;
      const loose = !p.confirmed;
      return [
        ...(p.name === "Respaldo" ? [] : [{ at: -z0, value: z0, assumed: loose }]),
        // The top of the piece is its height, and that one is known.
        { at: -z1, value: z1, assumed: Math.abs(z1 - h) < 0.5 ? looseHeight : loose },
      ];
    });
  const heights = levelMarks([{ at: 0, value: 0 }, ...levels], {
    ...options,
    x: w / 2 + size * 0.6,
  });

  const finish = (
    face: Face,
    notes: Partial<Pick<Drawing, "dims" | "texts" | "marks">>,
  ): Drawing => {
    const { dims = [], texts = [], marks = [] } = notes;
    const lines = seen[face].lines;
    return {
      bounds: boundsOf(
        lines.flatMap((l) => [l.a, l.b]),
        { dims, texts, balloons: balloons[face] },
      ),
      cuts: [],
      lines: clearOf(lines, balloons[face]),
      marks,
      dims,
      texts,
      balloons: balloons[face],
    };
  };
  return {
    front: finish("front", { ...heights, dims: [...across("front", w, 0), ...upright(-w / 2)] }),
    side: finish("side", { dims: [...across("side", d, 0), ...upright(-d / 2)] }),
    top: finish("top", {
      dims: [
        ...chain(
          [
            { at: -d / 2, assumed: looseSides },
            { at: d / 2, assumed: looseSides },
          ],
          { ...options, axis: "y", line: -w / 2 - size * 1.4, from: -w / 2 },
        ),
        ...chain(
          [
            { at: -w / 2, assumed: looseSides },
            { at: w / 2, assumed: looseSides },
          ],
          { ...options, axis: "x", line: d / 2 + gap, from: d / 2 },
        ),
      ],
    }),
  };
}
