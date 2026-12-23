import type {
  Component,
  PartChange,
  PartShape,
  PartSpec,
  Surface,
} from "@arquiagent/ops-schema";
import { groupOf, isLocked, partSpec } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";

import type { Doc } from "./doc.ts";
import { classifyEquipment, type EquipmentKind } from "./kinds.ts";
import { capital } from "./names.ts";
import { byPart, partName } from "./part-names.ts";

/**
 * La ficha de una pieza: qué partes tiene y qué se le puede cambiar a cada una. Sale de una tabla por
 * tipo de pieza y de lo que se dibuja, sin IA. Cada cambio es la misma orden `set_component` que arma
 * el asistente, así que los dos editan los mismos nodos.
 */

/** Una parte tal como se dibuja hoy (`pieceParts` de scene-core). */
export interface FormPart {
  id: string;
  group: string;
  surface: string | null;
  material: string | null;
  hidden: boolean;
  added: boolean;
  w: number;
  d: number;
  h: number;
  z: number;
}

type FieldKey =
  | "count"
  | "surface"
  | "pitch"
  | "material"
  | "w"
  | "d"
  | "h"
  | "z"
  | "from_left"
  | "from_front"
  | "from_floor"
  | "diameter"
  | "depth";

export type FormField = { key: FieldKey; label: string } & (
  | {
      kind: "length";
      mm: number | null;
      min: number;
      max: number;
      change: (mm: number) => Command;
    }
  | { kind: "count"; value: number; min: number; max: number; change: (count: number) => Command }
  | { kind: "surface"; value: Surface["kind"]; change: (kind: Surface["kind"]) => Command }
  | {
      kind: "material";
      value: string | null;
      /** null lo devuelve al de siempre, o al de su grupo. */
      change: (material: string | null) => Command;
    }
);

export interface FormNode {
  /** Id de la parte o del grupo. */
  id: string;
  name: string;
  /** false: la pieza puede llevarla y no la tiene. */
  on: boolean;
  /** Ponerla o sacarla. null: no se puede sacar. */
  toggle: ((on: boolean) => Command) | null;
  /** Medidas que nadie dio: se pusieron para poder dibujarla. */
  assumed: boolean;
  fields: FormField[];
  children: FormNode[];
  /** Otra pieza del plano (la puerta de un muro): se toca para ir a ella. */
  piece?: string;
  /** Pone una más, si es algo que se agrega de a uno. */
  add?: { label: string; command: Command };
}

export interface PieceForm {
  /** Un producto de marca: se lee y no se cambia. */
  locked: boolean;
  /** Lo que vale para toda la pieza. */
  fields: FormField[];
  nodes: FormNode[];
}

/** Lo que una ficha dice de un grupo de partes. */
interface GroupSheet {
  group: string;
  fields: readonly FieldKey[];
  /** De cada parte del grupo por separado. Sin esto, el grupo se cambia entero. */
  each?: readonly FieldKey[];
  /** Se puede poner y sacar. */
  optional?: boolean;
  /** Se agrega de a una con esta forma: un desagüe, una hendidura. */
  adds?: Extra;
}
interface Extra {
  name: string;
  another: string;
  shape: PartShape;
}

const FLAT = ["surface", "pitch", "material"] as const;
const PIPE = ["from_left", "from_floor", "diameter"] as const;
const ANY_COUNT = { min: 0, max: 40 };
/** Parte agregada con medidas que nadie dijo. */
export const ASSUMED = "ubicación y medidas supuestas";

const pipe = (axis: "y" | "z", diameter: number, height: number): PartShape => ({
  kind: "tube",
  axis,
  x: { at: "start", gap: 300, size: diameter },
  y: { at: "center", ...(axis === "z" ? { size: diameter } : {}) },
  z: { at: "start", gap: height, size: axis === "z" ? 150 : diameter },
});
const DRAIN: GroupSheet = {
  group: "drain",
  fields: [],
  each: PIPE,
  adds: { name: "Desagüe", another: "Agregar desagüe", shape: pipe("y", 50, 400) },
};
const VENT: GroupSheet = {
  group: "vent",
  fields: [],
  each: PIPE,
  adds: { name: "Ventilación", another: "Agregar ventilación", shape: pipe("y", 100, 2000) },
};
const NOTCH: GroupSheet = {
  group: "notch",
  fields: [],
  each: ["from_left", "from_front", "w", "d", "depth"],
  adds: {
    name: "Hendidura",
    another: "Agregar hendidura",
    shape: {
      kind: "box",
      cut: true,
      x: { at: "start", gap: 100, size: 200 },
      y: { at: "end", gap: 100, size: 150 },
      z: { at: "end", size: 20 },
    },
  },
};
const LEGS: GroupSheet = { group: "leg", fields: ["material"], optional: true };
const JOINTS: GroupSheet = { group: "joint", fields: ["material"], optional: true };
const LEVELS: GroupSheet = {
  group: "shelf",
  fields: ["count", ...FLAT],
  each: [...FLAT, "z"],
  optional: true,
};
const SPLASHBACK: GroupSheet = { group: "splashback", fields: ["material", "h"], optional: true };

const TABLE: readonly GroupSheet[] = [
  { group: "top", fields: [...FLAT] },
  LEGS,
  LEVELS,
  SPLASHBACK,
  NOTCH,
  JOINTS,
];
const SHELVES: readonly GroupSheet[] = [
  LEVELS,
  { group: "post", fields: ["count", "material"] },
  { group: "bracket", fields: ["material"], optional: true },
  JOINTS,
];
const SINK: readonly GroupSheet[] = [
  { group: "bowl", fields: ["count", "material"], each: ["w", "d", "h", "material"] },
  { group: "top", fields: [...FLAT] },
  { group: "faucet", fields: ["count", "material"], optional: true },
  SPLASHBACK,
  LEGS,
  LEVELS,
  DRAIN,
  JOINTS,
];
const HOOD: readonly GroupSheet[] = [
  { group: "filter", fields: ["count", "material"], optional: true },
  { group: "duct", fields: ["material"], optional: true },
  VENT,
];

/** Fichas por tipo de equipo. Lo que no está aquí usa la genérica. */
const SHEETS: Partial<Record<EquipmentKind, readonly GroupSheet[]>> = {
  counter: TABLE,
  shelving: SHELVES,
  wall_shelf: SHELVES,
  sink: SINK,
  hand_sink: SINK,
  hood: HOOD,
};
const GENERIC: readonly GroupSheet[] = [DRAIN, VENT];

/** Partes que son detalle del dibujo y no algo que se pida cambiar. */
const HIDDEN_GROUPS = /^(?:apron|lip|back_lip|plate|screen|glow|mark|line|base|seal)/;

export function pieceForm(doc: Doc, id: string, drawn: readonly FormPart[]): PieceForm | null {
  if (Object.hasOwn(doc.walls, id)) return wallForm(doc, id);
  const piece = Object.hasOwn(doc.equipment, id) ? doc.equipment[id] : undefined;
  const opening = Object.hasOwn(doc.openings, id) ? doc.openings[id] : undefined;
  if (!piece && !opening) return null;
  const kind = piece && classifyEquipment(piece);
  const maker = new Maker(id, (piece ?? opening)?.component, kind, drawn);
  const sheet = piece ? ((kind && SHEETS[kind]) ?? GENERIC) : [];
  const known = new Set(sheet.map(({ group }) => group));
  // Lo que se dibuja y la ficha no nombra también se puede cambiar.
  const others = [...new Set(drawn.map(({ group }) => group))]
    .filter((group) => !known.has(group) && !HIDDEN_GROUPS.test(group))
    .sort(byPart)
    .map((group): GroupSheet => {
      const parts = drawn.filter((part) => part.group === group);
      return {
        group,
        fields: parts.some(({ surface }) => surface !== null) ? FLAT : ["material"],
        optional: true,
      };
    });
  return {
    locked: piece !== undefined && isLocked(piece),
    fields: [maker.whole()],
    nodes: [...sheet, ...others].flatMap((entry) => maker.group(entry)),
  };
}

const WALL_PARTS = [
  ["core", "Construcción"],
  ["cladding", "Revestimiento"],
  ["paint", "Pintura"],
] as const;

function wallForm(doc: Doc, id: string): PieceForm {
  const component = doc.walls[id]?.component;
  const maker = new Maker(id, component, undefined, []);
  const layers = WALL_PARTS.map(([part, name]): FormNode => {
    const spec = component?.parts[part];
    const on = part === "core" || (spec !== undefined && spec.hidden !== true);
    return {
      id: part,
      name,
      on,
      toggle:
        part === "core"
          ? null
          : (next) => maker.command([next ? { part, hidden: false } : { part, reset: true }]),
      assumed: false,
      fields: on ? [maker.material(part, spec?.material ?? null)] : [],
      children: [],
    };
  });
  const openings = Object.values(doc.openings)
    .filter((opening) => opening.wall_id === id)
    .sort((a, b) => a.offset - b.offset)
    .map(
      (opening): FormNode => ({
        id: opening.id,
        name: { door: "Puerta", window: "Ventana", pass: "Vano" }[opening.type],
        on: true,
        toggle: null,
        assumed: false,
        fields: [],
        children: [],
        piece: opening.id,
      }),
    );
  return {
    locked: false,
    fields: [],
    nodes: [
      ...layers,
      {
        id: "openings",
        name: "Puertas y ventanas",
        on: openings.length > 0,
        toggle: null,
        assumed: false,
        fields: [],
        children: openings,
      },
      ...maker.group(DRAIN),
      ...maker.group(VENT),
    ],
  };
}

const SHOWN_LIMITS: Readonly<Record<string, readonly [number, number]>> = {
  pitch: [5, 1000],
  diameter: [10, 1000],
};

class Maker {
  readonly id: string;
  private readonly component: Component | undefined;
  private readonly kind: EquipmentKind | undefined;
  private readonly drawn: readonly FormPart[];

  constructor(
    id: string,
    component: Component | undefined,
    kind: EquipmentKind | undefined,
    drawn: readonly FormPart[],
  ) {
    this.id = id;
    this.component = component;
    this.kind = kind;
    this.drawn = drawn;
  }

  command(changes: PartChange[], material?: string | null): Command {
    return {
      verb: "set_component",
      id: this.id,
      changes,
      ...(material === undefined ? {} : { material }),
    };
  }

  whole(): FormField {
    return {
      key: "material",
      label: "Material",
      kind: "material",
      value: this.component?.material ?? null,
      change: (material) => this.command([], material),
    };
  }

  material(part: string, value: string | null): FormField {
    return {
      key: "material",
      label: "Material",
      kind: "material",
      value,
      change: (material) => this.command([{ part, material }]),
    };
  }

  group(sheet: GroupSheet): FormNode[] {
    const { group, optional = false, adds } = sheet;
    if (adds) return [this.extras(sheet, adds)];
    const parts = this.drawn.filter((part) => part.group === group);
    const [first] = parts;
    if (!first) return [];
    const present = parts.filter((part) => !part.hidden);
    const on = present.length > 0;
    const single = parts.length === 1 && first.id === group;
    const children =
      sheet.each && !single
        ? present.map((part): FormNode => {
            const count = present.length;
            return {
              id: part.id,
              name: this.nameOf(part.id, count),
              on: true,
              toggle: (next) => this.command([{ part: part.id, hidden: !next }]),
              assumed: false,
              fields: this.fields(sheet.each ?? [], part.id, part, count),
              children: [],
            };
          })
        : [];
    // Los niveles se leen de arriba hacia abajo, como se ven.
    if (group === "shelf") children.reverse();
    return [
      {
        id: group,
        name: this.nameOf(group),
        on,
        toggle: optional ? (next) => this.command([{ part: group, hidden: !next }]) : null,
        assumed: false,
        fields: on ? this.fields(sheet.fields, group, first, present.length) : [],
        children,
      },
    ];
  }

  /** Lo que se agrega de a uno. Cada uno guarda su propia forma y ubicación. */
  private extras({ group, each = [] }: GroupSheet, { name, another, shape }: Extra): FormNode {
    const stored = Object.entries(this.component?.parts ?? {})
      .filter(([part, spec]) => groupOf(part) === group && spec.shape && spec.hidden !== true)
      .sort(([a], [b]) => byPart(a, b));
    const next = Math.max(0, ...stored.map(([part]) => Number(part.slice(group.length + 1)) || 0)) + 1;
    return {
      id: group,
      name: { drain: "Desagües", vent: "Ventilación", notch: "Hendiduras" }[group] ?? name,
      on: stored.length > 0,
      toggle: null,
      assumed: false,
      fields: [],
      children: stored.map(([part, spec], at): FormNode => ({
        id: part,
        name: stored.length > 1 ? `${name} ${at + 1}` : name,
        on: true,
        toggle: () => this.command([{ part, reset: true }]),
        assumed: spec.approx === ASSUMED,
        fields: each.flatMap((key) => this.shapeField(key, part, spec)),
        children: [],
      })),
      add: {
        label: another,
        command: this.command([
          { part: `${group}_${next}`, name: name.toLowerCase(), shape, approx: ASSUMED },
        ]),
      },
    };
  }

  private shapeField(key: FieldKey, part: string, spec: PartSpec): FormField[] {
    const { shape } = spec;
    if (!shape) return [];
    const length = (label: string, mm: number | null, put: (mm: number) => PartShape): FormField => ({
      key,
      label,
      kind: "length",
      mm,
      min: key.startsWith("from_") ? 0 : 5,
      max: 10_000,
      change: (value) =>
        this.command([
          {
            part,
            shape: put(value),
            // Lo que ya midió una persona deja de ser supuesto.
            ...(spec.approx === ASSUMED ? { approx: null } : {}),
          },
        ]),
    });
    const { x, y, z } = shape;
    switch (key) {
      case "from_left":
        return [
          length("Desde la izquierda", x.at === "start" ? (x.gap ?? 0) : null, (gap) => ({
            ...shape,
            x: { ...x, at: "start", gap },
          })),
        ];
      case "from_front":
        return [
          length("Desde el frente", y.at === "end" ? (y.gap ?? 0) : null, (gap) => ({
            ...shape,
            y: { ...y, at: "end", gap },
          })),
        ];
      case "from_floor":
        return [
          length("Desde abajo", z.at === "start" ? (z.gap ?? 0) : null, (gap) => ({
            ...shape,
            z: { ...z, at: "start", gap },
          })),
        ];
      case "diameter":
        return [
          length("Diámetro", x.size ?? null, (size) => ({
            ...shape,
            x: { ...x, size },
            ...(shape.axis === "z" ? { y: { ...y, size } } : { z: { ...z, size } }),
          })),
        ];
      case "w":
        return [length("Ancho", x.size ?? null, (size) => ({ ...shape, x: { ...x, size } }))];
      case "d":
        return [length("Fondo", y.size ?? null, (size) => ({ ...shape, y: { ...y, size } }))];
      case "depth":
        return [
          length("Profundidad", z.size ?? null, (size) => ({ ...shape, z: { ...z, size } })),
        ];
      default:
        return [];
    }
  }

  private fields(
    keys: readonly FieldKey[],
    target: string,
    drawn: FormPart,
    count: number,
  ): FormField[] {
    const spec = partSpec(this.component, target);
    return keys.flatMap((key) => this.field(key, target, drawn, spec, count));
  }

  private field(
    key: FieldKey,
    part: string,
    drawn: FormPart,
    spec: PartSpec,
    count: number,
  ): FormField[] {
    const length = (label: string, mm: number | null, put: (mm: number) => PartChange): FormField => {
      const [min, max] = SHOWN_LIMITS[key] ?? [1, 10_000];
      return { key, label, kind: "length", mm, min, max, change: (value) => this.command([put(value)]) };
    };
    const surface = spec.surface ?? { kind: "solid" as const };
    switch (key) {
      case "count":
        return [
          {
            key,
            label: "Cuántas",
            kind: "count",
            value: count,
            ...ANY_COUNT,
            change: (value) => this.command([{ part, count: value }]),
          },
        ];
      case "surface":
        // No es una lámina: no hay cómo hacerla de rejilla.
        if (drawn.surface === null) return [];
        return [
          {
            key,
            label: "Construcción",
            kind: "surface",
            value: (spec.surface?.kind ?? drawn.surface) as Surface["kind"],
            change: (kind) => this.command([{ part, surface: { kind } }]),
          },
        ];
      case "pitch":
        if (!["grid", "bars", "perforated"].includes(surface.kind)) return [];
        return [
          length("Separación", surface.pitch ?? null, (pitch) => ({
            part,
            surface: { ...surface, pitch },
          })),
        ];
      case "material":
        return [this.material(part, spec.material ?? null)];
      case "z":
        return [length("Altura", drawn.z, (z) => ({ part, z }))];
      case "w":
      case "d":
      case "h":
        return [
          length({ w: "Ancho", d: "Fondo", h: "Alto" }[key], drawn[key], (mm) => ({
            part,
            size: { ...spec.size, [key]: mm },
          })),
        ];
      default:
        return [];
    }
  }

  private nameOf(part: string, count?: number): string {
    const spec = this.component?.parts[part];
    const text = partName(part, {
      ...(spec ? { spec } : {}),
      ...(this.kind ? { kind: this.kind } : {}),
      ...(count === undefined ? {} : { count }),
    });
    return capital(text.replace(/^(?:el|la|los|las) /, "").replace(/[«»]/g, ""));
  }
}
