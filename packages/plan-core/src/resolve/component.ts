import {
  type Component,
  type Equipment,
  groupOf,
  isLocked,
  MAX_COMPONENT_PARTS,
  type Op,
  type PartChange,
  type PartShape,
  type PartSpec,
  type ServicePoint,
} from "@arquiagent/ops-schema";

import { apply } from "../apply.ts";
import { canonicalJson } from "../doc.ts";
import { editWords } from "../edit-words.ts";
import { clearFinishes, finishPiece } from "../finishes.ts";
import { classifyEquipment, type EquipmentKind } from "../kinds.ts";
import { capital, human, nameOf } from "../names.ts";
import { byPart } from "../part-names.ts";
import { own } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { askOwnCopy, setPart } from "./part.ts";
import { resize } from "./resize.ts";
import {
  addService,
  freeSpot,
  innerSide,
  insideHeight,
  pointsOn,
  servicesOf,
  startsLeft,
} from "./services.ts";
import { Stop, stop } from "./stop.ts";

type SetComponent = CommandOf<"set_component">;
type Field = Exclude<keyof PartChange, "part" | "reset">;

const FIELDS = [
  "name",
  "count",
  "surface",
  "material",
  "hidden",
  "z",
  "size",
  "shift",
  "shape",
  "approx",
] as const satisfies readonly Field[];
/** Lo que vale para todo un grupo cuando se le dice al grupo. */
const SHARED = ["surface", "material", "hidden", "approx"] as const satisfies readonly Field[];

/**
 * La pieza con esos cambios encima. Lo que se le dice a un grupo vale para todas sus partes, también
 * para las que tenían algo propio, salvo las que se nombran en la misma orden. null: es la de siempre.
 */
export function changeComponent(
  before: Component | undefined,
  changes: readonly PartChange[],
  material?: string | null,
): Component | null {
  const parts = new Map<string, PartSpec>(Object.entries(before?.parts ?? {}));
  const named = new Map<string, PartChange>();
  for (const change of changes) {
    const earlier = named.get(change.part);
    named.set(change.part, earlier ? { ...earlier, ...change } : change);
  }
  const itemsOf = (group: string): string[] =>
    [...parts.keys()].filter((part) => part !== group && groupOf(part) === group);
  const put = (part: string, spec: PartSpec): void => {
    if (Object.keys(spec).length === 0) parts.delete(part);
    else parts.set(part, spec);
  };
  const without = (spec: PartSpec, field: Field): PartSpec =>
    Object.fromEntries(Object.entries(spec).filter(([key]) => key !== field));

  if (material !== undefined) {
    // "Toda de cobre" también es para la parte que era de otra cosa.
    for (const [part, spec] of [...parts]) put(part, without(spec, "material"));
  }
  for (const part of [...named.keys()].sort(byPart)) {
    const change = named.get(part) as PartChange;
    const group = groupOf(part) === part;
    if (change.reset) {
      for (const item of group ? itemsOf(part) : []) parts.delete(item);
      parts.delete(part);
    }
    if (group) {
      for (const field of SHARED) {
        if (change[field] === undefined) continue;
        for (const item of itemsOf(part)) put(item, without(parts.get(item) ?? {}, field));
      }
      const { count } = change;
      if (typeof count === "number") {
        for (const item of itemsOf(part)) {
          const added = parts.get(item)?.shape !== undefined;
          if (added) continue;
          if (Number(item.slice(part.length + 1)) > count) parts.delete(item);
          // Pedir cuatro es pedir que se vean cuatro, también la que se había sacado.
          else put(item, without(parts.get(item) ?? {}, "hidden"));
        }
      }
    }
    let spec: PartSpec = parts.get(part) ?? {};
    for (const field of FIELDS) {
      const value = change[field];
      if (value === undefined) continue;
      spec = value === null ? without(spec, field) : { ...spec, [field]: value };
    }
    // Otra construcción ya no es la aproximación de antes.
    if (change.surface !== undefined && change.approx === undefined) spec = without(spec, "approx");
    // Pedir tres es también pedir que estén.
    if (typeof change.count === "number" && change.count > 0 && change.hidden === undefined) {
      spec = without(spec, "hidden");
    }
    put(part, spec);
  }
  const whole = material === undefined ? before?.material : (material ?? undefined);
  if (whole === undefined && parts.size === 0) return null;
  const sorted = [...parts].sort(([a], [b]) => byPart(a, b));
  return { ...(whole === undefined ? {} : { material: whole }), parts: Object.fromEntries(sorted) };
}

export function setComponent(context: Ask, command: SetComponent): Draft {
  const { doc } = context;
  const { id } = command;
  const piece = own(doc.equipment, id);
  const opening = own(doc.openings, id);
  const wall = own(doc.walls, id);
  if (!piece && !opening && !wall) {
    stop(
      `${capital(nameOf(doc, id))} no se cambia por partes. Diga qué quiere y lo veo de otra forma.`,
    );
  }
  const parted = apartPoints(doc, id, (piece ?? opening ?? wall)?.component, command.changes);
  if (parted.points.length > 0) {
    return withPoints(context, { ...command, changes: parted.rest }, parted.points);
  }
  if (piece && isLocked(piece)) {
    askOwnCopy(context, piece, (next) => setComponent(next, command).ops);
  }
  if (wall) onlyDrawable(command.changes);
  const kind = piece && classifyEquipment(piece);
  const steps = new Steps(context);

  const changes = piece ? steps.structure(piece, command.changes) : command.changes;
  for (const dimension of ["width", "depth", "height"] as const) {
    const mm = command.size?.[dimension];
    if (mm === undefined) continue;
    const side = wall ? OF_WALL[dimension] : dimension;
    steps.run((now) => resize(now, { verb: "resize", id, dimension: side, mm }));
  }
  const base_z = command.size?.base_z;
  if (base_z !== undefined) {
    if (!piece) stop("A eso no se le cambia la altura desde el piso.");
    steps.add(
      [{ op: "equipment.set", id, patch: { base_z } }],
      `Quedó a ${human(base_z)} del piso.`,
    );
  }

  const before = (piece ?? opening ?? wall)?.component;
  const component = changeComponent(before, changes, command.material);
  if (component && Object.keys(component.parts).length > MAX_COMPONENT_PARTS) {
    stop("Son demasiadas partes distintas para una sola pieza.");
  }
  if (canonicalJson(component ?? null) !== canonicalJson(before ?? null)) {
    const op: Op = piece
      ? { op: "equipment.set", id, patch: { component } }
      : { op: opening ? "opening.set" : "wall.set", id, patch: { component } };
    const lines = editWords(changes, command.material, component, kind);
    steps.add([op], `${lines.join(". ") || "Cambié sus detalles"}.`);
  }
  const uncovered = uncover(doc, id, changes, command.material);
  if (uncovered.length > 0) {
    const lines =
      steps.said.length > 0 ? [] : editWords(changes, command.material, component, kind);
    steps.add(uncovered, lines.length > 0 ? `${lines.join(". ")}.` : "");
  }
  const { label } = command;
  // Un nombre que la haría otro equipo cambiaría su forma sin que nadie lo pidiera.
  if (piece && label && label !== piece.label && classifyEquipment({ label }) === kind) {
    steps.add([{ op: "equipment.set", id, patch: { label } }], `Ahora se llama «${label}».`);
  }
  const missing = command.missing ?? [];
  if (steps.ops.length === 0) {
    stop(
      missing.length > 0
        ? `No cambié nada. No pude: ${missing.join("; ")}.`
        : `${capital(nameOf(doc, id))} ya está así.`,
    );
  }
  const approx = changes.flatMap((change) => (change.approx ? [change.approx] : []));
  return {
    ops: steps.ops,
    said: [
      `Cambié ${nameOf(doc, id)}.`,
      ...steps.said.filter((line) => line !== ""),
      ...(approx.length > 0 ? [`Se dibuja aproximado: ${approx.join("; ")}.`] : []),
      ...(missing.length > 0 ? [`No pude: ${missing.join("; ")}.`] : []),
    ].join(" "),
  };
}

// ---------- Desagües y ventilaciones ----------

const POINT_OF: Readonly<Record<string, "drain" | "exhaust">> = { drain: "drain", vent: "exhaust" };
const WORD_OF = { drain: "desagüe", exhaust: "ventilación" } as const;

/**
 * Los desagües y ventilaciones de una pieza, con el nombre que tendrían como parte (`drain_1`). Así los
 * ve quien edita por partes; el dato es el punto. Se saltan los nombres que ocupa un plano de antes.
 */
export function pointParts(doc: Ask["doc"], id: string): { part: string; point: ServicePoint }[] {
  const old = (own(doc.walls, id) ?? own(doc.equipment, id))?.component?.parts ?? {};
  const all: ServicePoint[] = own(doc.walls, id)
    ? pointsOn(doc, id)
    : Object.values(servicesOf(doc)).filter((point) => point.equipment_ids.includes(id));
  return Object.entries(POINT_OF).flatMap(([group, service]) => {
    let n = 0;
    return all
      .filter((point) => point.service === service)
      .map((point) => {
        do n += 1;
        while (Object.hasOwn(old, `${group}_${n}`));
        return { part: `${group}_${n}`, point };
      });
  });
}

/**
 * Un desagüe o una ventilación no es una parte de la pieza: es un punto de la instalación, y ahí vive
 * el dato. Los planos de antes que lo tienen como parte lo siguen teniendo hasta que se saque.
 */
function apartPoints(
  doc: Ask["doc"],
  id: string,
  component: Component | undefined,
  changes: readonly PartChange[],
): { points: PartChange[]; rest: PartChange[] } {
  const old = Object.keys(component?.parts ?? {});
  const isPoint = ({ part }: PartChange): boolean => Object.hasOwn(POINT_OF, groupOf(part));
  const isOld = ({ part }: PartChange): boolean =>
    old.some((name) => name === part || groupOf(name) === part);
  const parts = pointParts(doc, id).map(({ part }) => part);
  return {
    // "Sin desagües" vale para los dos: los que son parte y los que son punto.
    points: changes.filter(
      (change) =>
        isPoint(change) && (!isOld(change) || parts.some((part) => groupOf(part) === change.part)),
    ),
    rest: changes.filter((change) => !isPoint(change) || isOld(change)),
  };
}

function withPoints(context: Ask, command: SetComponent, points: readonly PartChange[]): Draft {
  const { doc } = context;
  const { id, changes, material, size, label } = command;
  if (own(doc.openings, id)) {
    stop("Un desagüe o una ventilación va en el muro. Toque el muro y dígamelo de nuevo.");
  }
  const steps = new Steps(context);
  const gone = points.filter((change) => change.reset || change.hidden);
  if (gone.length > 0) steps.run(() => dropPoints(doc, id, gone));
  // Cuál es "el segundo" se decide con el plano como estaba, no después de cada cambio.
  const known = new Map(pointParts(doc, id).map(({ part, point }) => [part, point.id]));
  for (const change of points) {
    if (!gone.includes(change)) {
      steps.run((now) => pointChange(now, id, change, known.get(change.part)));
    }
  }
  if (changes.length > 0 || material !== undefined || size || label) {
    steps.run((now) => {
      try {
        return setComponent(now, command);
      } catch (error) {
        throw error instanceof Stop ? carrying(error, steps.ops) : error;
      }
    });
  } else if (command.missing?.length) {
    steps.said.push(`No pude: ${command.missing.join("; ")}.`);
  }
  return { ops: steps.ops, said: steps.said.join(" ") };
}

/** Si lo demás termina en una pregunta, la respuesta trae también los puntos. */
function carrying({ resolved }: Stop, ops: readonly Op[]): Stop {
  if (resolved.kind !== "question") return new Stop(resolved);
  const whole = resolved.options.every(({ command }) => command.verb === "raw");
  if (!whole) {
    return new Stop({
      ...resolved,
      text: `${resolved.text} El desagüe o la ventilación, dígamelo después: va aparte.`,
    });
  }
  const options = resolved.options.map((option) =>
    option.command.verb === "raw"
      ? { ...option, command: { ...option.command, ops: [...ops, ...option.command.ops] } }
      : option,
  );
  return new Stop({ ...resolved, options });
}

function pointChange(
  context: Ask,
  id: string,
  change: PartChange,
  known: string | undefined,
): Draft {
  const { doc } = context;
  const { part, shape, approx, name } = change;
  const service = POINT_OF[groupOf(part)] as "drain" | "exhaust";
  const point = known === undefined ? undefined : own(servicesOf(doc), known);
  if (!shape) {
    stop(
      `Para cambiar ${service === "drain" ? "un desagüe" : "una ventilación"}, tóquelo primero.`,
    );
  }
  // Lo aproximado no es un dato: esas medidas las puso quien lo armó, no la persona.
  const size = shape.kind === "tube" && !approx ? shape.x.size : undefined;
  const plainName = name ?? WORD_OF[service];
  // El punto no tiene diámetro propio: si lo dijo, queda en su nombre y no se pierde.
  const label =
    size !== undefined && !/\d/.test(plainName) ? `${plainName} de ${size} mm` : plainName;
  const named = label === "desagüe" ? {} : { label };
  const wall = own(doc.walls, id);
  if (!wall) {
    if (point) stop(`Para cambiar ${nameOf(doc, point.id)}, tóquelo primero.`);
    const draft = addService(context, { verb: "add_service", service, equipment_id: id, ...named });
    const placed = !approx && (shape.x.gap !== undefined || shape.z.gap !== undefined);
    return placed
      ? { ...draft, said: `${draft.said} No lo pude poner a la distancia que dijo: córralo usted.` }
      : draft;
  }
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const height = wall.height ?? doc.level.ceiling_h ?? 2400;
  const side =
    point?.host.on === "wall" ? point.host.side : innerSide(doc, wall, Math.round(length / 2));
  const fromLeft = approx ? undefined : distanceOf(shape.x, length);
  // La izquierda es la de quien mira el muro desde adentro, no la de cómo se dibujó.
  const along = fromLeft === undefined || startsLeft(side) ? fromLeft : length - fromLeft;
  const z = approx ? undefined : distanceOf(shape.z, height);
  if (point?.host.on === "wall") {
    if (z !== undefined) insideHeight(doc, wall, z);
    const host = {
      ...point.host,
      ...(along === undefined ? {} : { offset: freeSpot(doc, wall, along) }),
      ...(z === undefined ? {} : { z }),
    };
    const key = `${point.id}.host`;
    return {
      ops: [
        {
          op: "service.set",
          id: point.id,
          patch: { host, ...(size === undefined ? {} : { label }) },
        },
        ...(along !== undefined && Object.hasOwn(doc.facts, key)
          ? [{ op: "fact.set", key, fact: null } as const]
          : []),
      ],
      said: `Cambié ${nameOf(doc, point.id)}${z === undefined ? "" : `: queda a ${human(z)} del piso`}.`,
    };
  }
  return addService(context, {
    verb: "add_service",
    service,
    wall_id: id,
    ...(along === undefined ? {} : { along }),
    ...(z === undefined ? {} : { z }),
    ...named,
  });
}

/** Desde la izquierda, o desde abajo. Sin distancia: no lo dijo. */
function distanceOf({ at, gap }: PartShape["x"], room: number): number | undefined {
  if (at === "center") return room / 2 + (gap ?? 0);
  if (gap === undefined) return undefined;
  const from = at === "start" ? gap : room - gap;
  return from < 0 || at === "before" || at === "after"
    ? stop("Eso queda fuera del muro. Dígame a qué distancia va.")
    : from;
}

function dropPoints(doc: Ask["doc"], id: string, gone: readonly PartChange[]): Draft {
  const going = pointParts(doc, id)
    .filter(({ part }) =>
      gone.some((change) => change.part === part || change.part === groupOf(part)),
    )
    .map(({ point }) => point);
  if (going.length === 0) {
    const group = groupOf(gone[0]?.part ?? "drain");
    stop(`${capital(nameOf(doc, id))} no tiene ${WORD_OF[POINT_OF[group] ?? "drain"]}.`);
  }
  return {
    ops: going.map((point): Op => {
      const others = point.equipment_ids.filter((item) => item !== id);
      // Uno que comparten dos equipos sigue sirviendo al otro.
      return Object.hasOwn(doc.equipment, id) && others.length > 0
        ? { op: "service.set", id: point.id, patch: { equipment_ids: others } }
        : { op: "service.delete", id: point.id };
    }),
    said: `Saqué ${going.map((point) => nameOf(doc, point.id)).join(" y ")}.`,
  };
}

/** De qué parte habla una terminación: "e1/shelf_2:top" es de "shelf_2"; "e1:top", de la pieza. */
const partOf = (target: string, id: string): string =>
  target.startsWith(`${id}/`) ? (target.slice(id.length + 1).split(":")[0] ?? "") : "";
const isIn = (part: string, group: string): boolean =>
  part === group || part.startsWith(`${group}_`);

/**
 * Una terminación se ve encima del material de las partes. La que tapa lo que se acaba de pedir se
 * saca; si es de la pieza entera, se queda y la parte lleva la suya.
 */
function uncover(
  doc: Ask["doc"],
  id: string,
  changes: readonly PartChange[],
  material: string | null | undefined,
): Op[] {
  const worn = Object.keys(doc.finishes ?? {}).filter((target) => finishPiece(target) === id);
  if (worn.length === 0) return [];
  if (material !== undefined) return clearFinishes(doc, id);
  const left = new Set(worn);
  const put = new Map<string, string>();
  const own = changes.filter((change) => change.material !== undefined || change.reset);
  for (const { part, material: chosen } of own.toSorted((a, b) => byPart(a.part, b.part))) {
    // Las capas de un muro no son partes que se vean por separado.
    const layer = Object.hasOwn(doc.walls, id) && LAYERS.has(part);
    for (const target of left) {
      const on = partOf(target, id);
      if (layer ? on === "" : on !== "" && isIn(on, part)) left.delete(target);
    }
    for (const earlier of put.keys()) if (isIn(earlier, part)) put.delete(earlier);
    const covered = (on: string): boolean => on === "" || isIn(part, on);
    const hides = [...left].some((target) => covered(partOf(target, id)));
    if (chosen && !layer && (hides || [...put.keys()].some(covered))) put.set(part, chosen);
  }
  return [
    ...worn
      .filter((target) => !left.has(target))
      .map((target): Op => ({ op: "finish.clear", target })),
    ...[...put].map(([part, chosen]): Op => ({
      op: "finish.set",
      target: `${id}/${part}`,
      finish: { material: chosen },
    })),
  ];
}

const LAYERS: ReadonlySet<string> = new Set(["core", "cladding", "paint"]);
/** Lo que en un muro no se dibuja no se guarda diciendo que quedó. */
function onlyDrawable(changes: readonly PartChange[]): void {
  for (const { part, shape, surface, hidden, size, shift, z, count, reset } of changes) {
    if (shape?.cut) stop("Todavía no sé hacer un nicho o un rebaje en un muro. No cambié nada.");
    if (shape || reset || !LAYERS.has(part)) continue;
    if (part === "core" && hidden) {
      stop("El muro no puede quedar sin su construcción. Si no va, elimínelo.");
    }
    if (surface || size || shift || typeof z === "number" || typeof count === "number") {
      stop("De un muro se cambian su material, su espesor, su largo y su alto. No cambié nada.");
    }
  }
}

/** De un muro se dice el largo y el espesor. */
const OF_WALL = { width: "length", depth: "thickness", height: "height" } as const;

/** Cambios seguidos sobre la misma pieza, cada uno encima del anterior. */
class Steps {
  readonly ops: Op[] = [];
  readonly said: string[] = [];
  private context: Ask;

  constructor(context: Ask) {
    this.context = context;
  }

  run(step: (context: Ask) => Draft): void {
    const { ops, said } = step(this.context);
    this.add(ops, said);
  }

  add(ops: readonly Op[], said: string): void {
    const next = apply(this.context.doc, [...ops]);
    if (!next.ok) stop(next.error.message);
    this.context = { ...this.context, doc: next.value };
    this.ops.push(...ops);
    this.said.push(said);
  }

  /**
   * Las patas, la repisa de abajo y el respaldo ya tenían su propia forma de guardarse (`build`), que
   * sabe de qué se afirma un mesón sin patas. Lo demás sigue como cambio de partes.
   */
  structure(piece: Equipment, changes: readonly PartChange[]): PartChange[] {
    const { id } = piece;
    const kind = classifyEquipment(piece);
    const rest: PartChange[] = [];
    for (const change of changes) {
      const { hidden, ...others } = change;
      const more = Object.keys(others).length > 1;
      if (change.part === "leg" && typeof hidden === "boolean" && LEGGED.has(kind)) {
        const off = { verb: "set_part", id, part: "legs", on: !hidden } as const;
        const standing = piece.build?.stand !== undefined;
        if (hidden !== standing) {
          this.run((now) => {
            const draft = attempt(() => setPart(now, off));
            return draft ?? setPart(now, { ...off, hold: { kind: "base" } });
          });
        }
      } else if (change.part === "splashback" && typeof hidden === "boolean" && TABLES.has(kind)) {
        const has = piece.build?.splashback === true;
        if (hidden === has) {
          this.run((now) =>
            setPart(now, { verb: "set_part", id, part: "splashback", on: !hidden }),
          );
        }
      } else {
        rest.push(change);
        continue;
      }
      if (more) rest.push(others);
    }
    return rest;
  }
}
const LEGGED: ReadonlySet<EquipmentKind> = new Set(["counter", "sink", "hand_sink"]);
const TABLES: ReadonlySet<EquipmentKind> = new Set(["counter", "sink"]);

function attempt(draft: () => Draft): Draft | null {
  try {
    return draft();
  } catch {
    return null;
  }
}
