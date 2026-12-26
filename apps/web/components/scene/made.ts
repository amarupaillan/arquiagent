import { LIMITS, type Luminaire, type Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  type Described,
  finishMaterial,
  type FinishOp,
  insidePolygon,
  type Lamp,
  LAMP_KINDS,
  type Material,
  MATERIALS,
  type PartFinish,
  placedLamps,
  type SceneDoc,
  type SpaceInfo,
} from "@arquiagent/scene-core";

import { distanceText } from "../plan/format";
import { describePiece } from "../plan/pieces";

const GROUPS: Readonly<Record<Material["group"], string>> = {
  metal: "Metales",
  wall: "Muros",
  floor: "Pisos",
  ceiling: "Cielo falso",
  stone: "Piedras",
  wood: "Maderas",
  glass: "Vidrios",
  other: "Otros",
};
const FIRST: Readonly<Record<string, Material["group"]>> = {
  Piso: "floor",
  "Zona del piso": "floor",
  Muros: "wall",
  Cielo: "ceiling",
};

/** El catálogo para elegir, con lo que corresponde a esa parte primero. */
export function choicesFor(row: PartFinish): Array<{ title: string; materials: Material[] }> {
  const first = FIRST[row.part] ?? (row.part.startsWith("Lado de") ? "wall" : row.material.group);
  const groups = (Object.keys(GROUPS) as Material["group"][]).sort(
    (a, b) => Number(b === first) - Number(a === first),
  );
  return groups.flatMap((group) => {
    const materials = Object.values(MATERIALS).filter(
      (item) => item.group === group && item.key !== "sin-definir",
    );
    return materials.length > 0 ? [{ title: GROUPS[group], materials }] : [];
  });
}

/** Le pone un material a esa parte. Si había una terminación, conserva su giro y hasta dónde llega. */
export const putOn = (scene: SceneDoc, row: PartFinish, material: string): FinishOp[] =>
  row.targets.map((target) => {
    const old = Object.hasOwn(scene.materials, target) ? scene.materials[target] : undefined;
    // El color y la palmeta eran del material anterior.
    const { rotation, up_to_z } = old ?? {};
    return {
      op: "finish.set",
      target,
      finish: {
        material,
        ...(rotation === undefined ? {} : { rotation }),
        ...(up_to_z === undefined ? {} : { up_to_z }),
      },
    };
  });

/** Lo mismo en toda la pieza. Lo que tenían sus partes se va: si no, seguiría mandando. */
export const putOnAll = (
  scene: SceneDoc,
  id: string,
  rows: readonly PartFinish[],
  material: string,
): FinishOp[] => {
  const parts = new Set(rows.flatMap((row) => row.targets));
  return [
    ...Object.keys(scene.materials)
      .filter((target) => target !== id && (parts.has(target) || target.startsWith(`${id}:`)))
      .map((target): FinishOp => ({ op: "finish.clear", target })),
    { op: "finish.set", target: id, finish: { material } },
  ];
};

/** Como la nombra `describePlan`: un pedazo del piso con su propia terminación. */
const ZONE = "Zona del piso";
const keyOf = (finish: SceneDoc["materials"][string] | undefined): string | undefined =>
  finish && finishMaterial(finish)?.key;

/**
 * Deja esa parte como venía. Una zona del piso se saca entera. Si lo elegido estaba puesto a la pieza entera, se saca de la pieza
 * entera: no hay otra forma de que esa parte vuelva a ser la supuesta.
 */
export function takeOff(scene: SceneDoc, id: string, row: PartFinish): FinishOp[] {
  if (row.part === ZONE) return row.targets.map((zone) => ({ op: "zone.delete", id: zone }));
  const put = Object.keys(scene.materials);
  const own = put.filter((target) => row.targets.includes(target));
  const whole = put.filter(
    (target) =>
      keyOf(scene.materials[target]) === row.material.key &&
      (target === id || target.startsWith(`${id}:`) || target.startsWith(`${id}/`)),
  );
  return (own.length > 0 ? own : whole).map((target) => ({ op: "finish.clear", target }));
}

// ---------- Forma del cielo ----------

/** Hacia dónde sube o baja, como se ve el plano: `dir_deg` de `Ceiling`. */
export const SLOPES = [
  { deg: 180, name: "Izq." },
  { deg: 0, name: "Der." },
  { deg: 270, name: "Arriba" },
  { deg: 90, name: "Abajo" },
] as const;

export type CeilingForm =
  | { kind: "flat"; h: number }
  | { kind: "slope"; from: number; to: number; deg: number }
  /** Sube desde los dos lados hasta una cumbrera (`gable`) o en curva (`vault`). */
  | { kind: "gable" | "vault"; from: number; top: number; deg: number }
  /** Cualquier otro perfil: se cambia en el dibujo del corte, o diciéndolo. */
  | { kind: "other" };

const coverOf = (plan: PlanDoc, space: string) =>
  Object.values(plan.ceilings).find((c) => c.space_id === space && c.polygon === undefined);

export function ceilingForm(plan: PlanDoc, space: SpaceInfo): CeilingForm {
  const shape = coverOf(plan, space.id)?.shape;
  if (shape === undefined) return { kind: "flat", h: space.height + space.floor_z };
  if (shape.kind === "flat") return shape;
  const [from, to, end] = shape.points;
  const deg = ((shape.dir_deg % 360) + 360) % 360;
  const known = SLOPES.some((slope) => slope.deg === deg);
  if (!from || !to || !known) return { kind: "other" };
  const bulge = from.bulge ?? 0;
  if (shape.points.length === 2) {
    if (bulge === 0) return { kind: "slope", from: from.h, to: to.h, deg };
    // Bóveda: parte y llega a la misma altura y se curva hacia arriba.
    if (bulge < 0 && from.h === to.h) {
      const top = Math.round(from.h - (bulge * (to.u - from.u)) / 2);
      return { kind: "vault", from: from.h, top, deg };
    }
  }
  const straight = shape.points.every((point) => !point.bulge);
  return shape.points.length === 3 && end && straight && from.h === end.h && to.h > from.h
    ? { kind: "gable", from: from.h, top: to.h, deg }
    : { kind: "other" };
}

/** "Cielo a 2,40 m", o de cuánto a cuánto va si es inclinado. */
function ceilingText(plan: PlanDoc, space: SpaceInfo): string {
  const form = ceilingForm(plan, space);
  if (form.kind !== "flat" && form.kind !== "other") {
    const to = form.kind === "slope" ? form.to : form.top;
    const [low, high] = [form.from - space.floor_z, to - space.floor_z].map(distanceText);
    const shape = { slope: "inclinado", gable: "a dos aguas", vault: "en bóveda" }[form.kind];
    return `Cielo ${shape}, de ${low} a ${high}`;
  }
  const height = distanceText(space.height);
  return form.kind === "other" ? `Cielo desde ${height}` : `Cielo a ${height}`;
}

/** Deja el cielo de un recinto con esa forma. Los que no son planos van de una pared a la de enfrente. */
export function setCeilingForm(
  plan: PlanDoc,
  space: SpaceInfo,
  form: Exclude<CeilingForm, { kind: "other" }>,
): Op[] {
  const shape = form.kind === "flat" ? form : profileOf(space, form);
  const old = coverOf(plan, space.id);
  return [
    old === undefined
      ? { op: "ceiling.add", space_id: space.id, shape }
      : { op: "ceiling.set", id: old.id, patch: { shape } },
  ];
}

function profileOf(space: SpaceInfo, form: Extract<CeilingForm, { deg: number }>) {
  const { deg } = form;
  const dir = {
    x: Math.round(Math.cos((deg * Math.PI) / 180)),
    y: deg === 90 ? 1 : deg === 270 ? -1 : 0,
  };
  const along = (p: { x: number; y: number }): number => p.x * dir.x + p.y * dir.y;
  const origin = space.inside.reduce((best, p) => (along(p) < along(best) ? p : best));
  const span = Math.round(Math.max(...space.inside.map((p) => along(p) - along(origin))));
  const { from } = form;
  const points =
    form.kind === "slope"
      ? [
          { u: 0, h: from },
          { u: span, h: form.to },
        ]
      : form.kind === "gable"
        ? [
            { u: 0, h: from },
            { u: Math.round(span / 2), h: form.top },
            { u: span, h: from },
          ]
        : [
            { u: 0, h: from, bulge: vaultBulge(form.top - from, span) },
            { u: span, h: from },
          ];
  return {
    kind: "profile" as const,
    origin: { x: origin.x, y: origin.y },
    dir_deg: deg,
    points,
  };
}

/** La curva de una bóveda que sube `rise` en un tramo de `span`: a lo más, medio círculo. */
export const vaultBulge = (rise: number, span: number): number =>
  -Math.min(LIMITS.bulge.max, Math.max(10, rise) / (span / 2));

// ---------- Luces ----------

/** Temperaturas que se eligen con un toque. */
export const TONES = [
  { kelvin: 3000, name: "Cálida" },
  { kelvin: 4000, name: "Neutra" },
  { kelvin: 6500, name: "Fría" },
] as const;

/** Las que puso la persona dentro de ese recinto. */
export const lightsIn = (plan: PlanDoc, space: SpaceInfo): Luminaire[] =>
  Object.values(plan.lights ?? {})
    .filter((light) => insidePolygon(light.position, space.inside))
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));

/** Las que quedaron fuera de todo recinto: alumbran igual. */
export const looseLights = (plan: PlanDoc, spaces: readonly SpaceInfo[]): Luminaire[] =>
  Object.values(plan.lights ?? {}).filter(
    (light) => !spaces.some((space) => insidePolygon(light.position, space.inside)),
  );

/** La esquina de arriba a la izquierda del recinto: desde ahí se mide dónde va una luz. */
export const cornerOf = ({ inside }: SpaceInfo): { x: number; y: number } => ({
  x: Math.min(...inside.map((p) => p.x)),
  y: Math.min(...inside.map((p) => p.y)),
});

/** Una luz más, en el lugar del recinto más alejado de los muros y de las otras. */
export function oneMore(plan: PlanDoc, space: SpaceInfo): Op[] {
  const taken = lightsIn(plan, space).map((light) => light.position);
  const from = cornerOf(space);
  const [w, d] = [
    Math.max(...space.inside.map((p) => p.x)) - from.x,
    Math.max(...space.inside.map((p) => p.y)) - from.y,
  ];
  let best: { at: { x: number; y: number }; room: number } | null = null;
  const STEPS = 16;
  for (let i = 1; i < STEPS; i += 1) {
    for (let j = 1; j < STEPS; j += 1) {
      const at = {
        x: Math.round((from.x + (w * i) / STEPS) / 10) * 10,
        y: Math.round((from.y + (d * j) / STEPS) / 10) * 10,
      };
      if (!insidePolygon(at, space.inside)) continue;
      const room = Math.min(
        ...space.inside.map((a, k) =>
          toSegment(at, a, space.inside[(k + 1) % space.inside.length] ?? a),
        ),
        ...taken.map((other) => Math.hypot(at.x - other.x, at.y - other.y) / 2),
      );
      if (best === null || room > best.room + 1) best = { at, room };
    }
  }
  const last = lightsIn(plan, space).at(-1);
  if (best === null) return [];
  return [
    {
      op: "light.add",
      kind: last?.kind ?? "panel",
      position: best.at,
      kelvin: last?.kelvin ?? LAMP_KINDS.panel.kelvin,
    },
  ];
}

type P = { x: number; y: number };
function toSegment(p: P, a: P, b: P): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Las que alumbran un recinto, puestas o supuestas. */
export function lampsIn(
  plan: PlanDoc,
  described: Described,
  space: SpaceInfo,
  /** Desde dónde se mira, en mm: las supuestas tienen un máximo y parten por ahí. */
  eye: { x: number; y: number } | undefined = space.inside[0],
): Lamp[] {
  if (!eye) return [];
  return placedLamps(plan, described.solids, described.spaces, eye).filter(
    (lamp) => lamp.space === space.id,
  );
}

/** "4 paneles de cielo, 4000 K". */
export function lampsText(lamps: readonly Lamp[]): string {
  const counts = new Map<string, number>();
  for (const { kind, kelvin, lumens } of lamps) {
    const what = `${LAMP_KINDS[kind].name.toLowerCase()} ${lumens > 0 ? `de ${kelvin} K` : "apagado"}`;
    counts.set(what, (counts.get(what) ?? 0) + 1);
  }
  return [...counts].map(([what, count]) => `${count} × ${what}`).join(", ");
}

// ---------- Lo que se confirma antes de un render ----------

export interface Line {
  /** Lo que hay que elegir para corregirla. null: no es una pieza que se pueda elegir. */
  id: string | null;
  name: string;
  /** "Cuerpo: Acero inoxidable cepillado", y si nadie lo eligió. */
  parts: Array<{ text: string; assumed: boolean }>;
  /** Tiene algo que nadie eligió. */
  assumed: boolean;
}

export interface SceneSheet {
  spaces: Array<{ id: string; name: string; lines: Line[] }>;
  pieces: Line[];
  /** Cuántas líneas tienen algo supuesto. */
  assumed: number;
}

/** Las partes que se nombran de cada pieza: las que más se ven. */
const MOST_PARTS = 4;

export function sceneSheet(
  plan: PlanDoc,
  described: Described,
  /** Productos que salen con su propio 3D, y no con estas terminaciones. */
  models: ReadonlySet<string>,
  /** Desde dónde se saca la foto, en mm del plano: las luces supuestas dependen de eso. */
  eye: { x: number; y: number },
): SceneSheet {
  const partsOf = (rows: readonly PartFinish[]): Line["parts"] =>
    rows.map(({ part, material, assumed }) => {
      const name = `${material.name}${assumed ? " (supuesto)" : ""}`;
      return { text: part === "" ? name : `${part}: ${name}`, assumed };
    });
  const spaces = described.spaces.map((space) => {
    const id = Object.hasOwn(plan.spaces, space.id) ? space.id : null;
    const lamps = lampsIn(plan, described, space, eye);
    const supposed = lamps.some((lamp) => lamp.id === undefined);
    const rows = described.finishesOf(space.id);
    const surfaces = ["Piso", "Zona del piso", "Muros", "Cielo"].flatMap((part): Line[] => {
      const mine = rows.filter((row) => row.part === part);
      if (mine.length === 0) return [];
      return [
        {
          id,
          name: part === "Cielo" ? ceilingText(plan, space) : part,
          parts: partsOf(mine.map((row) => ({ ...row, part: "" }))),
          assumed: mine.some((row) => row.assumed),
        },
      ];
    });
    const lights: Line = {
      id,
      name: "Luces",
      parts: [
        {
          text:
            lamps.length === 0
              ? "Sin luces: solo entra la del día"
              : `${lampsText(lamps)}${supposed ? " (supuestas)" : ""}`,
          assumed: supposed || lamps.length === 0,
        },
      ],
      assumed: supposed || lamps.length === 0,
    };
    return { id: space.id, name: space.name ?? "Recinto sin nombre", lines: [...surfaces, lights] };
  });

  const loose = looseLights(plan, described.spaces);
  if (loose.length > 0) {
    const text = loose.length === 1 ? "1 luz" : `${loose.length} luces`;
    const parts = [
      { text: `${text}. Para sacarlas: Propiedades, sin nada elegido`, assumed: false },
    ];
    const line: Line = { id: null, name: "Luces", parts, assumed: false };
    spaces.push({ id: "loose", name: "Fuera de los recintos", lines: [line] });
  }

  const entities = [plan.equipment, plan.elements, plan.soffits, plan.openings];
  const pieces = entities
    .flatMap((record) => Object.keys(record))
    .flatMap((id): Line[] => {
      const info = describePiece(plan, id);
      if (!info || info.state === "demolish") return [];
      const product = plan.equipment[id]?.catalog_id;
      if (product !== undefined && models.has(product)) {
        const parts = [{ text: "El 3D de su producto, con sus colores", assumed: false }];
        return [{ id, name: info.name, parts, assumed: false }];
      }
      const rows = described.finishesOf(id);
      if (rows.length === 0) return [];
      const shown = rows.slice(0, MOST_PARTS);
      const rest = rows.length - shown.length;
      return [
        {
          id,
          name: info.name,
          parts: [
            ...partsOf(shown),
            ...(rest > 0
              ? [
                  {
                    text: `y ${rest} más`,
                    assumed: rows.slice(MOST_PARTS).some((row) => row.assumed),
                  },
                ]
              : []),
          ],
          assumed: rows.some((row) => row.assumed),
        },
      ];
    });
  const lines = [...spaces.flatMap((space) => space.lines), ...pieces];
  return { spaces, pieces, assumed: lines.filter((line) => line.assumed).length };
}
