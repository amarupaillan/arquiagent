/**
 * El corte de un recinto: su cielo visto de lado, con las cenefas y vigas que tiene, y qué se puede
 * mover ahí. Todo sale del plano y vuelve a él como operaciones. Las alturas van desde el piso del recinto.
 */
import { LIMITS, type Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  ceilingProfile,
  heightAtU,
  insidePolygon,
  pointInside,
  type SpaceInfo,
} from "@arquiagent/scene-core";

import { vaultBulge } from "./made";

export interface SectionPoint {
  u: number;
  h: number;
}

/** Algo que se arrastra o se escribe: un quiebre del cielo, la clave de una bóveda o el cielo plano. */
export interface Handle extends SectionPoint {
  id: string;
  name: string;
}

export interface Hanging {
  id: string;
  kind: "soffit" | "beam";
  name: string;
  /** El contorno en el corte. */
  outline: SectionPoint[];
  /** Cuánto baja la cenefa, o la altura bajo la viga. */
  value: number;
}

export interface Section {
  /** Cómo se llaman los dos extremos, mirando el plano. */
  ends: [string, string];
  line: SectionPoint[];
  handles: Handle[];
  hanging: Hanging[];
  /** Nadie dijo la altura. */
  assumed: boolean;
}

const ENDS: Record<number, [string, string]> = {
  0: ["Izquierda", "Derecha"],
  90: ["Arriba", "Abajo"],
  180: ["Derecha", "Izquierda"],
  270: ["Abajo", "Arriba"],
};

const coverOf = (plan: PlanDoc, space: string) =>
  Object.values(plan.ceilings).find((c) => c.space_id === space && c.polygon === undefined);

/** El cielo del recinto como perfil: uno plano es un tramo de pared a pared. */
function profileOf(plan: PlanDoc, space: SpaceInfo) {
  const shape = coverOf(plan, space.id)?.shape;
  const sloped = shape?.kind === "profile" ? shape : null;
  const flat = shape?.kind === "flat" ? shape.h : space.height + space.floor_z;
  const xs = space.inside.map((p) => p.x);
  const west = { x: Math.min(...xs), y: space.inside[0]?.y ?? 0 };
  const profile = ceilingProfile(
    sloped ?? {
      kind: "profile",
      origin: west,
      dir_deg: 0,
      points: [
        { u: 0, h: flat },
        { u: Math.max(...xs) - west.x, h: flat },
      ],
    },
  );
  const along = (p: { x: number; y: number }): number =>
    (p.x - profile.origin.x) * profile.dir.x + (p.y - profile.origin.y) * profile.dir.y;
  return { sloped, flat, profile, along };
}

export function sectionOf(plan: PlanDoc, space: SpaceInfo): Section {
  const { sloped, flat, profile, along } = profileOf(plan, space);
  const floor = space.floor_z;
  const us = space.inside.map(along);
  const [u0, u1] = [Math.min(...us), Math.max(...us)];
  const at = (u: number): SectionPoint => ({ u, h: heightAtU(profile, u) - floor });
  /** El cielo entre dos puntos, con sus quiebres. */
  const stretch = (from: number, to: number): SectionPoint[] => [
    at(from),
    ...profile.points.filter((p) => p.u > from && p.u < to).map((p) => at(p.u)),
    at(to),
  ];

  const deg = sloped ? ((sloped.dir_deg % 360) + 360) % 360 : 0;
  const points = sloped?.points ?? [];
  const handles: Handle[] = sloped
    ? points.map((p, i) => ({
        id: `point:${i}`,
        name: nameOfPoint(i, points.length, ENDS[deg]),
        u: p.u,
        h: p.h - floor,
      }))
    : [{ id: "flat", name: "Cielo", u: (u0 + u1) / 2, h: flat - floor }];
  const [first, second] = points;
  if (first && second && points.length === 2 && (first.bulge ?? 0) < 0) {
    const u = (first.u + second.u) / 2;
    // La altura exacta de la curva al medio: el dibujo la aproxima con tramos rectos.
    const rise = (-(first.bulge ?? 0) * (second.u - first.u)) / 2;
    const h = Math.round((first.h + second.h) / 2 + rise) - floor;
    handles.splice(1, 0, { id: "crown", name: "Clave", u, h });
  }

  const within = (p: { x: number; y: number }): boolean => insidePolygon(p, space.inside);
  const clamp = (u: number): number => Math.min(u1, Math.max(u0, u));
  const soffits = Object.values(plan.soffits)
    .filter((soffit) => soffit.state !== "demolish" && within(pointInside(soffit.polygon)))
    .map((soffit, i): Hanging => {
      const across = soffit.polygon.map(along);
      const top = stretch(clamp(Math.min(...across)), clamp(Math.max(...across)));
      const bottom = top.map((p) => ({ u: p.u, h: p.h - soffit.drop })).reverse();
      return {
        id: soffit.id,
        kind: "soffit",
        name: `Cenefa ${i + 1}: baja`,
        outline: [...top, ...bottom],
        value: soffit.drop,
      };
    });
  const beams = Object.values(plan.elements)
    .filter((e) => e.type === "beam" && e.state !== "demolish" && within(halfway(e.path)))
    .map((beam, i): Hanging => {
      const { section } = beam;
      const [wide, tall] =
        section.kind === "rect" ? [section.w, section.d] : [section.diameter, section.diameter];
      const across = beam.path.map(along);
      const from = clamp(Math.min(...across) - wide / 2);
      const to = clamp(Math.max(...across) + wide / 2);
      const low = beam.base_z - floor;
      return {
        id: beam.id,
        kind: "beam",
        name: beam.label ?? `Viga ${i + 1}: desde`,
        outline: [
          { u: from, h: low },
          { u: to, h: low },
          { u: to, h: low + tall },
          { u: from, h: low + tall },
        ],
        value: low,
      };
    });

  return {
    ends: ENDS[deg] ?? ["Un lado", "El otro"],
    line: stretch(u0, u1),
    handles,
    hanging: [...soffits, ...beams],
    assumed: coverOf(plan, space.id) === undefined && plan.level.ceiling_h === undefined,
  };
}

function nameOfPoint(i: number, count: number, ends: [string, string] | undefined): string {
  if (i === 0) return ends?.[0] ?? "Un lado";
  if (i === count - 1) return ends?.[1] ?? "El otro";
  return count === 3 ? "Cumbrera" : `Quiebre ${i}`;
}

const within = ({ min, max }: { min: number; max: number }, value: number): number =>
  Math.round(Math.min(max, Math.max(min, value)));

/** La mitad del primer tramo: está sobre la viga, aunque la viga doble. */
const halfway = ([a, b = a]: readonly { x: number; y: number }[]) => ({
  x: ((a?.x ?? 0) + (b?.x ?? 0)) / 2,
  y: ((a?.y ?? 0) + (b?.y ?? 0)) / 2,
});

/** Dejar un quiebre (o el cielo plano, o la clave) a `h` del piso. Sin cambio: lista vacía. */
export function moveHandle(plan: PlanDoc, space: SpaceInfo, id: string, h: number): Op[] {
  const cover = coverOf(plan, space.id);
  const target = within(LIMITS.ceilingHeightMm, h + space.floor_z);
  if (id === "flat") {
    const shape = { kind: "flat" as const, h: target };
    if (cover?.shape.kind === "flat" && cover.shape.h === target) return [];
    return [
      cover
        ? { op: "ceiling.set", id: cover.id, patch: { shape } }
        : { op: "ceiling.add", space_id: space.id, shape },
    ];
  }
  if (!cover || cover.shape.kind !== "profile") return [];
  const { shape } = cover;
  const [first, second] = shape.points;
  let points = shape.points;
  if (id === "crown") {
    if (!first || !second) return [];
    const span = second.u - first.u;
    // Lo que sube la curva sobre la recta que une sus dos apoyos.
    const rise = target - (first.h + second.h) / 2;
    const bulge = Math.round(vaultBulge(rise, span) * 10_000) / 10_000;
    points = [{ ...first, bulge }, second];
  } else {
    const index = Number(id.slice("point:".length));
    points = shape.points.map((p, i) => (i === index ? { ...p, h: target } : p));
  }
  if (JSON.stringify(points) === JSON.stringify(shape.points)) return [];
  return [{ op: "ceiling.set", id: cover.id, patch: { shape: { ...shape, points } } }];
}

/** Cuánto baja una cenefa, o a qué altura queda la viga. */
export function moveHanging(space: SpaceInfo, { id, kind, value }: Hanging, next: number): Op[] {
  if (Math.round(next) === Math.round(value)) return [];
  return kind === "soffit"
    ? [{ op: "soffit.set", id, patch: { drop: within(LIMITS.soffitDropMm, next) } }]
    : [
        {
          op: "element.set",
          id,
          // Ni bajo el piso ni más arriba que el cielo más alto que se acepta.
          patch: {
            base_z: within({ min: 0, max: LIMITS.ceilingHeightMm.max }, next) + space.floor_z,
          },
        },
      ];
}

/**
 * Un cielo con forma va en un recinto con nombre. Los planos leídos de un croquis lo traen como nota:
 * si el recinto tiene una sola nota corta, ese es su nombre y pasa a ser el del recinto. `ops` va antes
 * de las del cielo, en la misma orden.
 */
export function namedSpace(plan: PlanDoc, space: SpaceInfo): { ops: Op[]; space: SpaceInfo } {
  if (Object.hasOwn(plan.spaces, space.id)) return { ops: [], space };
  const notes = Object.values(plan.notes).filter(
    (note) => insidePolygon(note.position, space.inside) && /^[\p{L} ]{2,40}$/u.test(note.text),
  );
  const note = notes.length === 1 ? notes[0] : undefined;
  let n = 1;
  while (Object.hasOwn(plan.spaces, `r${n}`)) n += 1;
  const id = `r${n}`;
  const name = note?.text ?? "Recinto";
  const middle = pointInside(space.inside);
  const anchor = note?.position ?? { x: Math.round(middle.x), y: Math.round(middle.y) };
  return {
    ops: [
      ...(note ? [{ op: "note.delete" as const, id: note.id }] : []),
      { op: "space.add", id, name, anchor },
    ],
    space: { ...space, id, name },
  };
}
