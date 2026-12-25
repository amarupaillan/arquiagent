import { type Component, groupOf, partSpec, type PartSpec } from "@arquiagent/ops-schema";
import { partName } from "@arquiagent/plan-core";

import { askedCount, type Part } from "../equipment/kit.ts";
import { materialOf } from "../materials.ts";
import type { Shape, SimpleShape } from "../types.ts";
import { addedShapes, prism } from "./added.ts";
import {
  after,
  AXES,
  type Axis,
  type Bounds,
  boundsOf,
  isStill,
  joined,
  type Range,
  simpleShapes,
  span,
  STILL,
  type Stretch,
  stretchedShape,
} from "./shape.ts";
import {
  faceArea,
  fill,
  type Filled,
  isSheet,
  MAX_PIECES,
  type Panel,
  panelOf,
  withHole,
} from "./surface.ts";

/** What a generator draws of a piece, in its own frame. */
export interface Sketch {
  readonly parts: readonly Part[];
  /** Edges of the piece: what the added parts are measured from. */
  readonly frame: Bounds;
  /** Groups whose `count` the generator has already followed. */
  readonly counted: ReadonlySet<string>;
}

/** A part once changed. The hidden ones are here too: they can be brought back. */
export interface MadePart {
  readonly id: string;
  readonly added: boolean;
  readonly hidden: boolean;
  /** undefined: it is not a flat part. */
  readonly surface: NonNullable<PartSpec["surface"]>["kind"] | undefined;
  readonly material: string | undefined;
  /** The material was said of the whole piece and not of this part. */
  readonly shared?: boolean;
  /** Where it goes or how big it is was made up to be able to draw it. */
  readonly assumed?: boolean;
  /** None in a cut: what it took away is missing from the other parts. */
  readonly solids: readonly Part[];
  /** Room of a cut. */
  readonly room?: Bounds;
}

export interface Made {
  readonly parts: readonly MadePart[];
  /** Spanish, for the person: what was not drawn as asked. */
  readonly notes: readonly string[];
}

/** The parts of a piece with what the person changed in each one. */
export function applyComponent(sketch: Sketch, component: Component | undefined): Made {
  const { frame } = sketch;
  const notes = new Set<string>();
  const nameOf = (id: string): string => partName(id, { spec: { ...ownOf(component, id) } });
  const drawn = dealOut(sketch, component);
  const changes = component?.parts ?? {};
  const added = Object.entries(changes).filter(([, spec]) => spec.shape !== undefined);
  const taken = new Set(added.map(([id]) => id));

  const byPart = new Map<string, Part[]>();
  for (const part of drawn) {
    if (taken.has(part.part)) continue;
    byPart.set(part.part, [...(byPart.get(part.part) ?? []), part]);
  }
  /** Lowest edge of a group: a height given to the group moves all of it together. */
  const floors = new Map<string, number>();
  for (const [id, solids] of byPart) {
    const low = boundsOf(solids.map((s) => s.shape)).z[0];
    floors.set(groupOf(id), Math.min(floors.get(groupOf(id)) ?? Infinity, low));
  }

  interface Change {
    readonly by: Stretch;
    readonly hidden: boolean;
    readonly open: boolean;
  }
  const known = new Map<string, Change>();
  /** What happens to a part, with what happens to the one that carries it. */
  const changeOf = (id: string): Change => {
    const found = known.get(id);
    if (found !== undefined) return found;
    const solids = byPart.get(id) ?? [];
    const { on, idle } = solids[0] ?? {};
    const host = on !== undefined && byPart.has(on) ? changeOf(on) : undefined;
    const spec = partSpec(component, id);
    const carried = host?.by ?? STILL;
    const now = boundsOf(solids.map((s) => stretchedShape(s.shape, carried)));
    const low = ownOf(component, id).z ?? (spec.z === undefined ? undefined : groupZ(id, spec.z));
    // Glass over a door that is not a sheet any more covers nothing.
    const uncovered = host?.open === true && isGlass(id);
    const change = {
      by: after(carried, stretchOf(spec, low, now, frame)),
      hidden:
        idle === true
          ? host?.hidden === true || (spec.hidden ?? !spokenOf(id))
          : (spec.hidden ?? (host?.hidden === true || uncovered)),
      open: spec.surface !== undefined && spec.surface.kind !== "solid",
    };
    known.set(id, change);
    return change;
  };
  const spokenOf = (id: string): boolean =>
    Object.hasOwn(changes, id) || Object.hasOwn(changes, groupOf(id));
  const groupZ = (id: string, z: number): number => {
    const low = boundsOf((byPart.get(id) ?? []).map((s) => s.shape)).z[0];
    return z + low - (floors.get(groupOf(id)) ?? low);
  };

  const parts: MadePart[] = [];
  const finish = (id: string, solids: readonly Part[], hidden: boolean, isNew: boolean): void => {
    const spec = partSpec(component, id);
    const { material } = spec;
    if (material !== undefined && !hidden && materialOf(material) === undefined) {
      notes.add(
        `El material «${material.replace(/[-_]+/g, " ")}» todavía no está en el catálogo: la pieza se ve con el de siempre.`,
      );
    }
    const flat = mainSheets(id, solids, isNew);
    let surface = flat.size > 0 ? ("solid" as MadePart["surface"]) : undefined;
    let out = [...solids];
    const asked = spec.surface;
    if (asked !== undefined && asked.kind !== "solid") {
      if (flat.size === 0) {
        if (!hidden) notes.add(`${capital(nameOf(id))} no es una lámina: se deja como estaba.`);
      } else {
        surface = asked.kind;
        const most = Math.max(20, Math.floor(MAX_PIECES / flat.size));
        out = out.map((solid) => {
          const panel = flat.get(solid);
          if (panel === undefined) return solid;
          const filled = fill(panel, asked, most);
          if (!hidden) for (const note of surfaceNotes(asked, filled, nameOf(id))) notes.add(note);
          const shape = joined(filled.shapes);
          return shape === undefined || filled.plain ? solid : { ...solid, shape };
        });
      }
    }
    const shared =
      ownOf(component, id).material === undefined &&
      ownOf(component, groupOf(id)).material === undefined;
    const assumed = isNew && spec.approx !== undefined;
    parts.push({ id, added: isNew, hidden, surface, material, shared, assumed, solids: out });
  };

  for (const [id, solids] of byPart) {
    const { by, hidden } = changeOf(id);
    const moved = isStill(by)
      ? solids
      : solids.map((s) => ({ ...s, shape: stretchedShape(s.shape, by) }));
    finish(id, moved, hidden, false);
  }

  for (const [id, own] of added) {
    if (own.shape === undefined) continue;
    const spec = partSpec(component, id);
    const shapes = addedShapes(own.shape, frame, own.count);
    if (shapes.length === 0) continue;
    const by = stretchOf(spec, spec.z, boundsOf(shapes), frame);
    if (own.shape.cut) {
      const cut = shapes.map((shape) => stretchedShape(shape, by));
      const holes = cut.map((shape) => boundsOf([shape]));
      const room = boundsOf(cut);
      const hidden = spec.hidden === true;
      if (!hidden) {
        if (!holes.map((hole) => carve(hole, parts)).includes(true))
          notes.add(`${capital(nameOf(id))} no toca ninguna lámina: no se dibuja.`);
        else if (own.shape.kind === "tube") {
          notes.add(`${capital(nameOf(id))} se dibuja con las orillas rectas.`);
        }
      }
      const none = { surface: undefined, material: undefined, solids: [] };
      parts.push({ id, added: true, hidden, ...none, room });
      continue;
    }
    const look =
      isGlass(id) || materialOf(spec.material ?? "")?.group === "glass" ? "glass" : "steel";
    const placed = shapes.map((shape) => stretchedShape(shape, by));
    const slivers = placed.some((shape) => {
      const box = boundsOf([shape]);
      return AXES.some((axis) => span(box[axis]) < THINNEST);
    });
    if (slivers && spec.hidden !== true) {
      notes.add(`En ${nameOf(id)} no caben tantas: se dibuja entera, sin separarlas.`);
    }
    const solids = (slivers ? [prism(atLeast(boundsOf(placed)))] : placed).map(
      (shape, i): Part => ({
        name: i === 0 ? id : `${id}_r${i + 1}`,
        part: id,
        look,
        shape,
      }),
    );
    if (look === "glass" && spec.hidden !== true) openFor(solids, parts);
    finish(id, solids, spec.hidden === true, true);
    // One part, one solid, however many times it is repeated.
    const last = parts.at(-1);
    const whole = joined((last?.solids ?? []).flatMap((s) => simpleShapes(s.shape)));
    if (last !== undefined && whole !== undefined) {
      parts[parts.length - 1] = { ...last, solids: [{ name: id, part: id, look, shape: whole }] };
    }
  }

  for (const [id, spec] of Object.entries(changes)) {
    if (spec.shape !== undefined) continue;
    const group = groupOf(id);
    const there = parts.filter((p) => groupOf(p.id) === group && !p.added).length;
    if (there === 0 && spec.count !== 0 && !(id !== group && askedCount(component, group) === 0)) {
      notes.add(`Esta pieza no tiene ${nameOf(id)}: ese cambio no se dibuja.`);
    } else if (id === group && spec.count !== undefined && there !== spec.count) {
      notes.add(`De ${nameOf(id)} se dibujan ${there} y no ${spec.count}.`);
    }
  }
  return { parts, notes: [...notes] };
}

/** Thinner than this, mm, a repeated piece is not a solid any more: its two faces are the same one. */
const THINNEST = 0.05;
/** The least a part can be asked to measure, mm: an edge thinner than that grows from its middle. */
const atLeast = (box: Bounds, least = 1): Bounds => {
  const wide = ([a, b]: Range): Range =>
    b - a >= least ? [a, b] : [(a + b - least) / 2, (a + b + least) / 2];
  return { x: wide(box.x), y: wide(box.y), z: wide(box.z) };
};

/** "All of it in copper" is not said of its glass, its knobs or its burners. */
const NOT_BODY: ReadonlySet<string> = new Set(["glass", "rubber", "burner"]);
export const materialSeen = ({ material, shared }: MadePart, look: string): string | undefined =>
  shared === true && NOT_BODY.has(look) ? undefined : material;

const ownOf = (component: Component | undefined, id: string): PartSpec =>
  component !== undefined && Object.hasOwn(component.parts, id) ? (component.parts[id] ?? {}) : {};

const isGlass = (id: string): boolean => /^(window|glass)$/.test(groupOf(id));
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const mm = (value: number): string => `${String(Math.round(value * 10) / 10).replace(".", ",")} mm`;

/**
 * Another number of a group that the generator does not count: the first one, repeated along the
 * width the group took. One alone and narrow has the width of what carries it, or of the piece.
 */
function dealOut({ parts, frame, counted }: Sketch, component: Component | undefined): Part[] {
  let out = [...parts];
  for (const group of Object.keys(component?.parts ?? {})) {
    const count = counted.has(group) ? undefined : askedCount(component, group);
    if (count === undefined) continue;
    const ids = [...new Set(out.filter((p) => groupOf(p.part) === group).map((p) => p.part))];
    const [first] = ids;
    if (first === undefined || ids.length === count) continue;
    const own = out.filter((p) => p.part === first);
    const riders = out.filter((p) => p.on === first);
    const box = boundsOf(own.map((p) => p.shape));
    const all = boundsOf(out.filter((p) => ids.includes(p.part)).map((p) => p.shape));
    const host = out.filter((p) => p.part === own[0]?.on);
    const free = host.length > 0 ? boundsOf(host.map((p) => p.shape)).x : frame.x;
    const alone = ids.length === 1 && span(box.x) < 0.5 * span(free);
    const width = alone ? free : all.x;
    const cell = span(width) / Math.max(1, count);
    const k = Math.min(1, (0.96 * cell) / span(box.x));
    const middle = (box.x[0] + box.x[1]) / 2;
    const stays = (p: Part): boolean =>
      !ids.includes(p.part) && !(p.on !== undefined && ids.includes(p.on));
    // What rides on another part keeps its name: the joint of the shelf is not the one of the top.
    const used = new Set(out.filter(stays).map((p) => p.part));
    const riderId = (part: string, n: number): string => {
      const kind = groupOf(part);
      let at = n;
      while (used.has(`${kind}_${at}`)) at += 1;
      used.add(`${kind}_${at}`);
      return `${kind}_${at}`;
    };
    const copies = Array.from({ length: count }, (_, i): Part[] => {
      const id = count === 1 ? first : `${group}_${i + 1}`;
      const by: Stretch = {
        scale: { x: k, y: 1, z: 1 },
        move: { x: width[0] + (i + 0.5) * cell - k * middle, y: 0, z: 0 },
      };
      const copy = (p: Part, part: string): Part => ({
        ...p,
        name: p.name.startsWith(p.part) ? part + p.name.slice(p.part.length) : `${part}_${p.name}`,
        part,
        shape: stretchedShape(p.shape, by),
      });
      const named = new Map(
        [...new Set(riders.map((p) => p.part))].map((part) => [part, riderId(part, i + 1)]),
      );
      return [
        ...own.map((p) => copy(p, id)),
        ...riders.map((p) => ({ ...copy(p, named.get(p.part) ?? p.part), on: id })),
      ];
    }).flat();
    const at = out.findIndex((p) => p.part === first);
    out = [...out.slice(0, at).filter(stays), ...copies, ...out.slice(at).filter(stays)];
  }
  return out;
}

/**
 * Size, height and shift of a part. A side that is on an edge of the piece stays on it; otherwise
 * it grows from its middle, and up from its base.
 */
function stretchOf(
  { size, shift }: PartSpec,
  z: number | undefined,
  now: Bounds,
  frame: Bounds,
): Stretch {
  if (size === undefined && shift === undefined && z === undefined) return STILL;
  const scale = { x: 1, y: 1, z: 1 };
  const move = { x: 0, y: 0, z: 0 };
  const asked: Record<Axis, number | undefined> = { x: size?.w, y: size?.d, z: size?.h };
  for (const axis of AXES) {
    const length = span(now[axis]);
    const wanted = asked[axis];
    if (wanted !== undefined && length > 0) {
      scale[axis] = wanted / length;
      move[axis] = anchorOf(axis, now[axis], frame[axis]) * (1 - scale[axis]);
    }
  }
  if (z !== undefined) move.z = z - now.z[0] * scale.z;
  for (const axis of AXES) move[axis] += shift?.[axis] ?? 0;
  return { scale, move };
}

function anchorOf(axis: Axis, [a, b]: Range, [low, high]: Range): number {
  const [first, last] = [Math.abs(a - low) < 1, Math.abs(b - high) < 1];
  if (first !== last) return first ? a : b;
  return axis === "z" ? a : (a + b) / 2;
}

/** The biggest face of a part, with the same sheet in the other bays. */
function mainSheets(id: string, solids: readonly Part[], all: boolean): Map<Part, Panel> {
  const sheets = solids.flatMap((solid): [Part, Panel][] => {
    const panel = panelOf(solid.shape);
    return panel === undefined ? [] : [[solid, panel]];
  });
  const [first] = [...sheets].sort((a, b) => faceArea(b[1]) - faceArea(a[1]));
  if (first === undefined || !isSheet(first[1])) return new Map();
  const bay = (name: string): boolean => name.replace(/_b\d+$/, "") === id;
  if (all) return new Map(sheets.filter(([, panel]) => isSheet(panel)));
  if (!bay(first[0].name)) return new Map([first]);
  return new Map(sheets.filter(([solid, panel]) => bay(solid.name) && isSheet(panel)));
}

/** Makes the hole of a window in the sheets it goes through: behind solid steel it is not seen. */
function openFor(windows: readonly Part[], parts: MadePart[]): void {
  for (const { shape: window } of windows) {
    const hole = boundsOf([window]);
    parts.forEach((part, i) => {
      if (part.surface !== "solid" || part.hidden || isGlass(part.id)) return;
      const solids = part.solids.map((solid) => {
        let cut = false;
        const pieces = simpleShapes(solid.shape).flatMap((shape): readonly SimpleShape[] => {
          const panel = panelOf(shape);
          const left = panel && isSheet(panel) ? withHole(panel, hole) : undefined;
          cut ||= left !== undefined;
          return left ?? [shape];
        });
        const shape: Shape | undefined = joined(pieces);
        return shape === undefined || !cut ? solid : { ...solid, shape };
      });
      parts[i] = { ...part, solids };
    });
  }
}

/**
 * Takes a box out of the sheets it meets. Where it is less deep than the sheet, a bottom is left.
 * false: it meets none.
 */
function carve(hole: Bounds, parts: MadePart[]): boolean {
  let carved = false;
  parts.forEach((part, i) => {
    if (part.hidden || isGlass(part.id)) return;
    const solids = part.solids.flatMap((solid): Part[] => {
      let cut = false;
      const left = simpleShapes(solid.shape).flatMap((shape): readonly SimpleShape[] => {
        const panel = panelOf(shape);
        if (panel === undefined || panel.lean !== undefined || !isSheet(panel)) return [shape];
        const { box } = panel;
        const meet = (axis: Axis): Range => [
          Math.max(box[axis][0], hole[axis][0]),
          Math.min(box[axis][1], hole[axis][1]),
        ];
        const [x, y, z] = [meet("x"), meet("y"), meet("z")];
        if ([x, y, z].some((range) => span(range) < 0.5)) return [shape];
        cut = true;
        const kept: Bounds[] = [
          { ...box, y: [box.y[0], y[0]] },
          { ...box, y: [y[1], box.y[1]] },
          { ...box, x: [box.x[0], x[0]], y },
          { ...box, x: [x[1], box.x[1]], y },
          { x, y, z: [box.z[0], z[0]] },
          { x, y, z: [z[1], box.z[1]] },
        ];
        return kept.filter((b) => AXES.every((axis) => span(b[axis]) >= 0.5)).map(prism);
      });
      if (!cut) return [solid];
      carved = true;
      const shape = joined(left);
      return shape === undefined ? [] : [{ ...solid, shape }];
    });
    parts[i] = { ...part, solids };
  });
  return carved;
}

function surfaceNotes(
  { kind }: NonNullable<PartSpec["surface"]>,
  { pitch, bar, plain }: Filled,
  name: string,
): string[] {
  const what = {
    grid: ["La rejilla se dibuja", "una varilla"],
    bars: ["Las barras se dibujan", "una barra"],
    perforated: ["La lámina perforada se dibuja", "un hoyo"],
    hooks: ["Los ganchos se dibujan", "uno"],
  }[kind as string] ?? ["Se dibuja", "una pieza"];
  if (plain) return [`En ${name} no caben los hoyos: se dibuja como lámina lisa.`];
  const out: string[] = [];
  if (pitch !== undefined) {
    out.push(`${what[0]} con ${what[1]} cada ${mm(pitch)} para que la maqueta no se ponga lenta.`);
  }
  if (bar !== undefined) {
    out.push(
      kind === "perforated"
        ? `Los hoyos de ${name} se dibujan de ${mm(bar)}: más grandes se juntarían.`
        : `El grosor en ${name} se dibuja de ${mm(bar)}: más grueso no cabe.`,
    );
  }
  return out;
}
