import type {
  Ceiling,
  Element,
  Equipment,
  Opening,
  Soffit,
  Space,
  State,
  Wall,
} from "@arquiagent/ops-schema";

import { type Collection, diffDocs } from "./diff.ts";
import type { Doc } from "./doc.ts";
import { completeDoc } from "./doc.ts";
import { dist, type Point, pointInPolygon } from "./geometry.ts";
import { interiorRooms } from "./interior.ts";
import { classifyEquipment, type EquipmentKind, plain } from "./kinds.ts";
import { capital, human, nameOf } from "./names.ts";
import { componentWords } from "./part-names.ts";

export type ChangeKind = "added" | "removed" | "moved" | "changed";

/** Un cambio como se le cuenta a una persona. */
export interface PlanChange {
  kind: ChangeKind;
  /** Las piezas en cada versión. Casi siempre es una sola, con el mismo id en las dos. */
  before: string[];
  after: string[];
  text: string;
}

export interface PlanComparison {
  /** Lo agregado, lo quitado, lo movido y lo cambiado, en ese orden. */
  changes: PlanChange[];
  /** También cambiaron cotas, notas corridas o datos internos, que no se listan. */
  minor: boolean;
}

/** Menos que esto es redondeo. */
const SAME_MM = 1;
const SAME_M2 = 0.05;

const ORDER: readonly ChangeKind[] = ["added", "removed", "moved", "changed"];

/** Campos que no le dicen nada al cliente. */
const INTERNAL: ReadonlySet<string> = new Set([
  "attach",
  "provisional",
  "category",
  "moved_from",
  "stroke_ids",
  "anchor",
  "use",
  "library_id",
]);

interface Pair {
  collection: Collection;
  before: string;
  after: string;
  fields: string[];
}

/** Qué cambió entre dos versiones de un plano, en palabras simples. */
export function comparePlans(first: Doc, second: Doc): PlanComparison {
  const [from, to] = [completeDoc(first), completeDoc(second)];
  const diff = diffDocs(from, to);
  const { added, removed, pairs } = rejoin(from, to, diff);
  const changes: PlanChange[] = [];
  let minor = diff.facts.length > 0;

  for (const { ids, text } of grouped(to, added)) {
    changes.push({
      kind: "added",
      before: [],
      after: ids,
      text: text("Se agregó", "Se agregaron"),
    });
  }
  for (const { ids, text } of grouped(from, removed)) {
    changes.push({
      kind: "removed",
      before: ids,
      after: [],
      text: text("Se quitó", "Se quitaron"),
    });
  }
  minor ||= [...added, ...removed].some(({ collection }) => isMinor(collection));

  pairs.push(...carriedOpenings(from, to, pairs));
  const shifts = wallShifts(from, to, pairs);
  for (const pair of pairs) {
    const told = isMinor(pair.collection) ? null : describe(from, to, pair, shifts);
    // Un muro estirado por su vecino cambió, pero no es una cota ni un dato interno.
    if (told === null) {
      minor ||=
        isMinor(pair.collection) ||
        pair.collection === "notes" ||
        pair.fields.some((field) => INTERNAL.has(field));
    } else changes.push({ ...told, before: [pair.before], after: [pair.after] });
  }
  if (diff.level.includes("ceiling_h")) {
    const now = to.level.ceiling_h;
    const text =
      now === undefined
        ? "La altura general del cielo quedó sin definir"
        : `La altura general del cielo ahora es ${human(now)}${was(from.level.ceiling_h)}`;
    changes.push({ kind: "changed", before: [], after: [], text });
  }
  changes.push(...roomChanges(from, to), ...lightChanges(from, to));
  return {
    changes: ORDER.flatMap((kind) => changes.filter((change) => change.kind === kind)),
    minor,
  };
}

/** Las luces, juntas: "Se agregaron 3 luces". */
function lightChanges(from: Doc, to: Doc): PlanChange[] {
  const [old, now] = [from.lights ?? {}, to.lights ?? {}];
  const ids = diffDocs(from, to).lights;
  const added = ids.filter((id) => !Object.hasOwn(old, id));
  const removed = ids.filter((id) => !Object.hasOwn(now, id));
  const both = ids.filter((id) => Object.hasOwn(old, id) && Object.hasOwn(now, id));
  const stays = (id: string): boolean => {
    const [a, b] = [old[id]?.position, now[id]?.position];
    return a !== undefined && b !== undefined && dist(a, b) <= SAME_MM;
  };
  const moved = both.filter((id) => !stays(id));
  const changed = both.filter(stays);
  const told = (kind: ChangeKind, which: string[], one: string, many: string): PlanChange[] =>
    which.length === 0
      ? []
      : [
          {
            kind,
            before: kind === "added" ? [] : which,
            after: kind === "removed" ? [] : which,
            text: which.length === 1 ? `${one} una luz` : `${many} ${which.length} luces`,
          },
        ];
  return [
    ...told("added", added, "Se agregó", "Se agregaron"),
    ...told("removed", removed, "Se quitó", "Se quitaron"),
    ...told("moved", moved, "Se movió", "Se movieron"),
    ...told("changed", changed, "Cambió", "Cambiaron"),
  ];
}

const isMinor = (collection: Collection): boolean =>
  collection === "dimensions" || collection === "underlays";

// ---------- La misma pieza con otro id ----------

interface Ref {
  collection: Collection;
  id: string;
}

/**
 * Al leer de nuevo un croquis, la misma pieza puede llegar con otro id. Se juntan las que ocupan el
 * mismo lugar y, si no, los equipos del mismo nombre y tamaño, partiendo por los más cercanos.
 */
function rejoin(
  from: Doc,
  to: Doc,
  diff: ReturnType<typeof diffDocs>,
): { added: Ref[]; removed: Ref[]; pairs: Pair[] } {
  const pairs: Pair[] = diff.changed.map(({ collection, id, fields }) => ({
    collection,
    before: id,
    after: id,
    fields,
  }));
  const removed: Ref[] = [...diff.removed];
  const added: Ref[] = [];
  const join = (old: Ref, now: Ref): void => {
    removed.splice(removed.indexOf(old), 1);
    const { collection } = old;
    const fields = fieldsThatDiffer(entity(from, old), entity(to, now));
    if (fields.length > 0) pairs.push({ collection, before: old.id, after: now.id, fields });
  };
  for (const now of diff.added) {
    const place = placeOf(to, now);
    const old = removed.find(
      (item) => item.collection === now.collection && placeOf(from, item) === place,
    );
    if (old) join(old, now);
    else added.push(now);
  }
  const near = added
    .filter(({ collection }) => collection === "equipment")
    .flatMap((now) =>
      removed
        .filter(({ collection }) => collection === "equipment")
        .map((old) => ({ old, now, a: from.equipment[old.id], b: to.equipment[now.id] })),
    )
    .flatMap(({ old, now, a, b }) =>
      a && b && alike(a, b) ? [{ old, now, away: dist(a.position, b.position) }] : [],
    )
    .sort((p, q) => p.away - q.away);
  for (const { old, now } of near) {
    if (!removed.includes(old) || !added.includes(now)) continue;
    join(old, now);
    added.splice(added.indexOf(now), 1);
  }
  return { added, removed, pairs };
}

const entity = (doc: Doc, { collection, id }: Ref): object =>
  (doc[collection] as Record<string, object>)[id] ?? {};

const alike = (a: Equipment, b: Equipment): boolean =>
  plain(a.label) === plain(b.label) &&
  Math.abs(a.footprint.w - b.footprint.w) <= SAME_MM &&
  Math.abs(a.footprint.d - b.footprint.d) <= SAME_MM;

function fieldsThatDiffer(before: object, after: object): string[] {
  const [old, now] = [before, after] as [Record<string, unknown>, Record<string, unknown>];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].filter(
    (key) => key !== "id" && JSON.stringify(old[key]) !== JSON.stringify(now[key]),
  );
}

const spot = (p: Point): string => `${Math.round(p.x)},${Math.round(p.y)}`;
/** Las mismas puntas son el mismo lugar, se parta por donde se parta. */
const spots = (points: readonly Point[]): string => points.map(spot).sort().join(" ");

/** Qué es y dónde está, sin su id. Dos piezas con lo mismo son la misma. */
function placeOf(doc: Doc, ref: Ref): string {
  const { collection, id } = ref;
  if (collection === "walls") {
    const wall = doc.walls[id] as Wall;
    return spots([wall.a, wall.b]);
  }
  if (collection === "openings") {
    const ends = openingEnds(doc, doc.openings[id] as Opening);
    return ends ? `${doc.openings[id]?.type} ${spots(ends)}` : id;
  }
  if (collection === "equipment") {
    const item = doc.equipment[id] as Equipment;
    return `${plain(item.label)} ${spot(item.position)}`;
  }
  if (collection === "spaces") return plain(doc.spaces[id]?.name ?? "");
  if (collection === "notes") return plain(doc.notes[id]?.text ?? "");
  if (collection === "soffits") return spots(doc.soffits[id]?.polygon ?? []);
  if (collection === "ceilings") return coverOf(doc, doc.ceilings[id] as Ceiling);
  if (collection === "elements") {
    const { type, path } = doc.elements[id] as Element;
    return `${type} ${spots(path)}`;
  }
  return JSON.stringify({ ...entity(doc, ref), id: "" });
}

/** Qué cubre un cielo: su contorno o el recinto, por su nombre. */
function coverOf(doc: Doc, { polygon, space_id }: Ceiling): string {
  if (polygon) return spots(polygon);
  return space_id === undefined ? "" : plain(doc.spaces[space_id]?.name ?? space_id);
}

/** Vanos que quedaron en otro lugar sin que cambiara su ficha: su muro se estiró por el lado del que se miden. */
function carriedOpenings(from: Doc, to: Doc, pairs: readonly Pair[]): Pair[] {
  const known = new Set(pairs.map(({ after }) => after));
  return Object.values(to.openings).flatMap((now): Pair[] => {
    const old = from.openings[now.id];
    if (!old || known.has(now.id)) return [];
    const [had, has] = [openingEnds(from, old), openingEnds(to, now)];
    if (!had || !has || dist(middle(had), middle(has)) <= SAME_MM) return [];
    return [{ collection: "openings", before: now.id, after: now.id, fields: ["offset"] }];
  });
}

// ---------- Lo agregado y lo quitado ----------

type Verb = (one: string, many: string) => string;

const PLURALS = {
  walls: ["un muro", "muros"],
  soffits: ["una cenefa", "cenefas"],
  ceilings: ["un cielo", "cielos"],
} as const;
const OPENINGS = {
  door: ["una puerta", "puertas"],
  window: ["una ventana", "ventanas"],
  pass: ["un paso", "pasos"],
} as const;

/** Junta lo que se nombra igual: "Se agregaron 3 muros". */
function grouped(doc: Doc, refs: readonly Ref[]): Array<{ ids: string[]; text: Verb }> {
  const groups = new Map<string, { ids: string[]; one: string; many: string | null }>();
  for (const ref of refs) {
    if (isMinor(ref.collection)) continue;
    const { id } = ref;
    const words =
      ref.collection === "openings"
        ? OPENINGS[(doc.openings[id] as Opening).type]
        : ref.collection in PLURALS
          ? PLURALS[ref.collection as keyof typeof PLURALS]
          : null;
    const one =
      words?.[0] ??
      (ref.collection === "notes" ? `la nota “${doc.notes[id]?.text ?? ""}”` : nameOf(doc, id));
    const key = `${ref.collection} ${one}`;
    const group = groups.get(key) ?? { ids: [], one, many: words?.[1] ?? null };
    group.ids.push(id);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ ids, one, many }) => ({
    ids,
    text: (single, plural) => {
      if (ids.length === 1) return `${isPlural(one) ? plural : single} ${one}`;
      return many
        ? `${plural} ${ids.length} ${many}`
        : `${isPlural(one) ? plural : single} ${one} (${ids.length} unidades)`;
    },
  }));
}

const isPlural = (name: string): boolean => /^(los|las) /.test(name);

// ---------- Lo que cambió en una pieza ----------

type Vector = Point;

/** Cuánto se corrió cada muro que se movió entero, por su id de antes. */
function wallShifts(from: Doc, to: Doc, pairs: readonly Pair[]): Map<string, Vector> {
  const shifts = new Map<string, Vector>();
  for (const { collection, before, after } of pairs) {
    if (collection !== "walls") continue;
    const shift = shiftOf(wallEnds(from, before), sameWay(from, to, before, after));
    if (shift && size(shift) > SAME_MM) shifts.set(before, shift);
  }
  return shifts;
}

const wallEnds = (doc: Doc, id: string): [Point, Point] => {
  const wall = doc.walls[id] as Wall;
  return [wall.a, wall.b];
};

/** Las puntas del muro de ahora, en el sentido del de antes. */
function sameWay(from: Doc, to: Doc, before: string, after: string): [Point, Point] {
  const [a, b] = wallEnds(from, before);
  const [p, q] = wallEnds(to, after);
  return dist(a, p) + dist(b, q) <= dist(a, q) + dist(b, p) ? [p, q] : [q, p];
}

const size = (v: Vector): number => Math.hypot(v.x, v.y);

/** El corrimiento, si todos los puntos se movieron lo mismo. */
function shiftOf(before: readonly Point[], after: readonly Point[]): Vector | null {
  const [p, q] = [before[0], after[0]];
  if (!p || !q || before.length !== after.length) return null;
  const by = { x: q.x - p.x, y: q.y - p.y };
  return before.every((point, i) => {
    const now = after[i] as Point;
    return dist({ x: point.x + by.x, y: point.y + by.y }, now) <= SAME_MM;
  })
    ? by
    : null;
}

function openingEnds(doc: Doc, opening: Opening): [Point, Point] | null {
  const wall = doc.walls[opening.wall_id];
  if (!wall) return null;
  const length = dist(wall.a, wall.b) || 1;
  const at = (along: number): Point => ({
    x: wall.a.x + ((wall.b.x - wall.a.x) / length) * along,
    y: wall.a.y + ((wall.b.y - wall.a.y) / length) * along,
  });
  return [at(opening.offset), at(opening.offset + opening.width)];
}

const middle = ([a, b]: readonly [Point, Point]): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** Lo que se va diciendo de una pieza, con el verbo en singular o plural. */
class Told {
  readonly parts: string[] = [];
  moved = false;
  private readonly many: boolean;
  /** Campos que ya se dijeron, o que se vio que no cambian nada. */
  private readonly seen = new Set<string>();
  private readonly fields: ReadonlySet<string>;

  constructor(fields: readonly string[], many: boolean) {
    this.fields = new Set(fields);
    this.many = many;
  }
  /** ¿Cambió alguno? Queda por dicho. */
  on(...fields: string[]): boolean {
    for (const field of fields) this.seen.add(field);
    return fields.some((field) => this.fields.has(field));
  }
  say(one: string, many = one): void {
    this.parts.push(this.many ? many : one);
  }
  shift(by: Vector): void {
    if (size(by) <= SAME_MM) return;
    this.moved = true;
    this.say(`se movió ${directions(by)}`, `se movieron ${directions(by)}`);
  }
  /** Lo que cambió y nadie dijo: se avisa igual. */
  get rest(): boolean {
    return [...this.fields].some((field) => !this.seen.has(field) && !INTERNAL.has(field));
  }
}

function describe(
  from: Doc,
  to: Doc,
  pair: Pair,
  shifts: ReadonlyMap<string, Vector>,
): Pick<PlanChange, "kind" | "text"> | null {
  const { collection, before, after } = pair;
  const name = nameOf(from, before);
  const told = new Told(pair.fields, isPlural(name));
  const [old, now] = [
    entity(from, { collection, id: before }),
    entity(to, { collection, id: after }),
  ];
  switch (collection) {
    case "equipment":
      equipment(told, old as Equipment, now as Equipment);
      break;
    case "walls":
      wall(told, from, to, pair, shifts);
      break;
    case "openings":
      opening(told, from, to, pair, shifts);
      break;
    case "soffits":
      soffit(told, old as Soffit, now as Soffit);
      break;
    case "ceilings":
      ceiling(
        told,
        old as Ceiling,
        now as Ceiling,
        coverOf(from, old as Ceiling) !== coverOf(to, now as Ceiling),
      );
      break;
    case "elements":
      element(told, old as Element, now as Element);
      break;
    case "spaces":
      space(told, old as Space, now as Space);
      break;
    case "notes": {
      const text = to.notes[after]?.text;
      if (!pair.fields.includes("text")) return null;
      return {
        kind: "changed",
        text: `La nota “${from.notes[before]?.text}” ahora dice “${text}”`,
      };
    }
  }
  if (told.rest) told.say("tiene otros detalles distintos", "tienen otros detalles distintos");
  if (told.parts.length === 0) return null;
  return {
    kind: told.moved ? "moved" : "changed",
    text: `${capital(name)} ${listed(told.parts)}`,
  };
}

const listed = (parts: readonly string[]): string =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;

/** " (antes 80 cm)", o nada si antes no se sabía. */
const was = (mm: number | undefined): string => (mm === undefined ? "" : ` (antes ${human(mm)})`);

/** "1,20 m a la derecha y 30 cm hacia abajo", como se ve en el plano. */
function directions(by: Vector): string {
  const parts: string[] = [];
  const least = Math.max(SAME_MM, size(by) * 0.02);
  if (Math.abs(by.x) > least) {
    parts.push(`${human(by.x)} hacia la ${by.x > 0 ? "derecha" : "izquierda"}`);
  }
  if (Math.abs(by.y) > least) parts.push(`${human(by.y)} hacia ${by.y > 0 ? "abajo" : "arriba"}`);
  return parts.join(" y ");
}

const STATES = {
  existing: ["queda como existente", "quedan como existentes"],
  new: ["queda entre lo nuevo", "quedan entre lo nuevo"],
  demolish: ["queda por retirar", "quedan por retirar"],
} as const satisfies Record<State, readonly [string, string]>;

function state(told: Told, now: State | undefined): void {
  if (!told.on("state")) return;
  if (now) told.say(STATES[now][0], STATES[now][1]);
  else told.say("ya no tiene estado propio", "ya no tienen estado propio");
}

/** Alto de la pieza y altura a la que va. */
function heights(
  told: Told,
  old: { height?: number | undefined; base_z?: number | undefined },
  now: { height?: number | undefined; base_z?: number | undefined },
): void {
  if (told.on("height")) {
    if (now.height === undefined) told.say("quedó sin alto definido", "quedaron sin alto definido");
    else {
      const text = `${human(now.height)} de alto${was(old.height)}`;
      told.say(`ahora tiene ${text}`, `ahora tienen ${text}`);
    }
  }
  if (told.on("base_z") && (old.base_z ?? 0) !== (now.base_z ?? 0)) {
    const text = `a ${human(now.base_z ?? 0)} del piso${was(old.base_z)}`;
    told.say(`queda ${text}`, `quedan ${text}`);
  }
}

function equipment(told: Told, old: Equipment, now: Equipment): void {
  const resized = told.on("footprint");
  if (told.on("position")) {
    const by = { x: now.position.x - old.position.x, y: now.position.y - old.position.y };
    // Al agrandarse hacia un lado, el centro se corre la mitad: eso no es moverse.
    const grown = Math.hypot(now.footprint.w - old.footprint.w, now.footprint.d - old.footprint.d);
    if (!resized || size(by) > grown / 2 + SAME_MM) told.shift(by);
  }
  if (told.on("rotation")) {
    const turn = (((now.rotation - old.rotation) % 360) + 360) % 360;
    const angle = Math.round(Math.min(turn, 360 - turn));
    if (angle > 0) {
      told.moved = true;
      told.say(`giró ${angle}°`, `giraron ${angle}°`);
    }
  }
  if (resized) {
    const measure = ({ footprint: { w, d } }: Equipment): string => `${human(w)} × ${human(d)}`;
    if (measure(now) !== measure(old)) {
      const text = `${measure(now)} (antes ${measure(old)})`;
      told.say(`ahora mide ${text}`, `ahora miden ${text}`);
    }
  }
  heights(told, old, now);
  if (told.on("label")) told.say(`ahora es “${now.label}”`, `ahora son “${now.label}”`);
  if (told.on("catalog_id")) {
    if (now.catalog_id === undefined) {
      told.say("ya no tiene un modelo definido", "ya no tienen un modelo definido");
    } else if (old.catalog_id === undefined) {
      told.say("ahora tiene un modelo definido", "ahora tienen un modelo definido");
    } else told.say("ahora es de otro modelo", "ahora son de otro modelo");
  }
  if (told.on("build")) build(told, old.build ?? {}, now.build ?? {});
  inside(told, old, now, classifyEquipment(now));
  if (told.on("mount")) told.say("se monta de otra forma", "se montan de otra forma");
  state(told, now.state);
}

/** Cómo está armada, sin los materiales: de esos habla la comparación de terminaciones. */
export function partsWords(
  { component }: Pick<Equipment, "component">,
  kind?: EquipmentKind,
): string[] {
  if (component === undefined) return [];
  const parts = Object.entries(component.parts).map(([id, spec]) => [
    id,
    Object.fromEntries(Object.entries(spec).filter(([key]) => key !== "material")),
  ]);
  return componentWords({ parts: Object.fromEntries(parts) }, kind);
}

function inside(
  told: Told,
  old: Pick<Equipment, "component">,
  now: Pick<Equipment, "component">,
  kind?: EquipmentKind,
): void {
  if (!told.on("component")) return;
  const [had, has] = [partsWords(old, kind), partsWords(now, kind)];
  const fresh = has.filter((words) => !had.includes(words));
  const gone = had.filter((words) => !has.includes(words));
  if (fresh.length > 0) told.say(`cambió por partes (${fresh.join("; ")})`);
  else if (gone.length > 0) told.say(`ya no tiene un cambio en sus partes (${gone.join("; ")})`);
}

function build(
  told: Told,
  old: NonNullable<Equipment["build"]>,
  now: NonNullable<Equipment["build"]>,
): void {
  if (old.stand !== now.stand) {
    if (now.stand === "wall")
      told.say("se afirma al muro, sin patas", "se afirman al muro, sin patas");
    else if (now.stand === "base")
      told.say("llega hasta el piso, sin patas", "llegan hasta el piso, sin patas");
    else told.say("va con patas", "van con patas");
  }
  // Sin decirlo, un mesón va con repisa y sin respaldo.
  for (const [key, what, usual] of [
    ["shelf", "repisa abajo", true],
    ["splashback", "respaldo", false],
  ] as const) {
    const has = now[key] ?? usual;
    if (has === (old[key] ?? usual)) continue;
    told.say(`va ${has ? "con" : "sin"} ${what}`, `van ${has ? "con" : "sin"} ${what}`);
  }
}

function wall(
  told: Told,
  from: Doc,
  to: Doc,
  { before, after }: Pair,
  shifts: ReadonlyMap<string, Vector>,
): void {
  const [old, now] = [from.walls[before] as Wall, to.walls[after] as Wall];
  if (told.on("a", "b")) {
    const shift = shifts.get(before);
    const ends = sameWay(from, to, before, after);
    if (shift) told.shift(shift);
    else if (!pulledAlong(from, wallEnds(from, before), ends, shifts)) {
      const [had, has] = [dist(old.a, old.b), dist(now.a, now.b)];
      if (Math.abs(had - has) > SAME_MM) told.say(`ahora mide ${human(has)} de largo${was(had)}`);
      else if (shiftOf(wallEnds(from, before), ends) === null) told.say("cambió de dirección");
    }
  }
  if (told.on("thickness")) {
    told.say(`ahora tiene ${human(now.thickness)} de espesor${was(old.thickness)}`);
  }
  heights(told, old, now);
  inside(told, old, now);
  if (told.on("kind")) {
    told.say(
      { existing: "queda como existente", new: "queda como nuevo", demolish: "queda por demoler" }[
        now.kind
      ],
    );
  }
}

/** Se estiró solo porque se corrió un muro con el que hace esquina. */
function pulledAlong(
  from: Doc,
  before: readonly [Point, Point],
  after: readonly [Point, Point],
  shifts: ReadonlyMap<string, Vector>,
): boolean {
  return before.every((end, i) => {
    const now = after[i] as Point;
    if (dist(end, now) <= SAME_MM) return true;
    return [...shifts].some(
      ([id, by]) =>
        wallEnds(from, id).some((corner) => dist(corner, end) <= SAME_MM) &&
        dist({ x: end.x + by.x, y: end.y + by.y }, now) <= SAME_MM,
    );
  });
}

function opening(
  told: Told,
  from: Doc,
  to: Doc,
  { before, after }: Pair,
  shifts: ReadonlyMap<string, Vector>,
): void {
  const [old, now] = [from.openings[before] as Opening, to.openings[after] as Opening];
  const resized = told.on("width");
  if (told.on("offset", "wall_id")) {
    const [ends, seen] = [openingEnds(from, old), openingEnds(to, now)];
    if (ends && seen) {
      const [p, q] = [middle(ends), middle(seen)];
      const by = { x: q.x - p.x, y: q.y - p.y };
      const along = shifts.get(old.wall_id) ?? { x: 0, y: 0 };
      const own = size({ x: by.x - along.x, y: by.y - along.y });
      if (own > (resized ? Math.abs(now.width - old.width) / 2 : 0) + SAME_MM) told.shift(by);
    }
  }
  if (resized) told.say(`ahora mide ${human(now.width)} de ancho${was(old.width)}`);
  if (told.on("type")) {
    told.say(`ahora es ${OPENINGS[now.type][0]}`);
  }
  if (told.on("swing", "hinge") && now.type === "door" && old.type === "door") {
    const flipped = runsBackwards(from.walls[old.wall_id], to.walls[now.wall_id]);
    if (leafOf(old, false) !== leafOf(now, flipped)) told.say("abre de otra forma");
  }
  if (told.on("sill")) {
    if (now.sill === undefined) told.say("quedó sin altura de partida definida");
    else told.say(`ahora parte a ${human(now.sill)} del piso${was(old.sill)}`);
  }
  if (told.on("head")) {
    if (now.head === undefined) told.say("quedó sin altura superior definida");
    else told.say(`ahora llega a ${human(now.head)} de altura${was(old.head)}`);
  }
  state(told, now.state);
}

/** ¿El mismo muro, dibujado partiendo de la otra punta? */
const runsBackwards = (a: Wall | undefined, b: Wall | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  (a.b.x - a.a.x) * (b.b.x - b.a.x) + (a.b.y - a.a.y) * (b.b.y - b.a.y) < 0;

/**
 * En qué punta tiene la bisagra y hacia qué lado abre, como lo dibuja `drawing.ts`. Las dos cosas se
 * miden según el sentido del muro: `flipped` las cuenta en el sentido contrario.
 */
function leafOf({ swing, hinge }: Opening, flipped: boolean): string {
  const atEnd = (hinge ?? (swing === "right" ? "end" : "start")) === "end";
  const side = (swing === "right") !== flipped ? "right" : "left";
  return swing === "double" ? `double ${side}` : `${atEnd !== flipped ? "end" : "start"} ${side}`;
}

function outline(told: Told, before: readonly Point[], after: readonly Point[]): void {
  if (spots(before) === spots(after)) return;
  const shift = shiftOf(before, after);
  if (shift) told.shift(shift);
  else told.say("cambió de forma");
}

function soffit(told: Told, old: Soffit, now: Soffit): void {
  if (told.on("polygon")) outline(told, old.polygon, now.polygon);
  if (told.on("drop")) told.say(`ahora baja ${human(now.drop)} desde el cielo${was(old.drop)}`);
  if (told.on("edge")) told.say("tiene otro canto");
  state(told, now.state);
}

function ceiling(told: Told, old: Ceiling, now: Ceiling, elsewhere: boolean): void {
  if (told.on("shape")) {
    if (old.shape.kind === "flat" && now.shape.kind === "flat") {
      told.say(`ahora está a ${human(now.shape.h)}${was(old.shape.h)}`);
    } else told.say("cambió de forma");
  }
  if (told.on("polygon", "space_id") && elsewhere) told.say("cubre otra zona");
  state(told, now.state);
}

function element(told: Told, old: Element, now: Element): void {
  if (told.on("path")) outline(told, old.path, now.path);
  if (told.on("section")) {
    const measure = ({ section }: Element): string =>
      section.kind === "round"
        ? `${human(section.diameter)} de diámetro`
        : `${human(section.w)} × ${human(section.d)}`;
    told.say(`ahora mide ${measure(now)} (antes ${measure(old)})`);
  }
  heights(told, old, now);
  if (told.on("label") && now.label !== undefined) told.say(`ahora se llama “${now.label}”`);
  state(told, now.state);
}

function space(told: Told, old: Space, now: Space): void {
  if (told.on("name")) told.say(`ahora se llama “${now.name}”`);
  if (told.on("floor_z")) {
    told.say(`tiene el piso a ${human(now.floor_z ?? 0)} de altura${was(old.floor_z)}`);
  }
}

// ---------- Superficies ----------

/** Recintos con nombre que quedaron más grandes o más chicos. */
function roomChanges(from: Doc, to: Doc): PlanChange[] {
  const [old, now] = [namedRooms(from), namedRooms(to)];
  const metres = (value: number): string => `${value.toFixed(1).replace(".", ",")}`;
  return [...now].flatMap(([key, room]): PlanChange[] => {
    const before = old.get(key);
    if (!before || Math.abs(before.area - room.area) <= SAME_M2) return [];
    const [a, b] = [metres(before.area), metres(room.area)];
    if (a === b) return [];
    return [
      {
        kind: "changed",
        before: before.id,
        after: room.id,
        text: `La superficie de “${room.name}” pasa de ${a} a ${b} m²`,
      },
    ];
  });
}

/** Por nombre. Uno repetido no se compara: no se sabe cuál es cuál. */
function namedRooms(doc: Doc): Map<string, { id: string[]; name: string; area: number }> {
  const rooms = interiorRooms(doc);
  const found = new Map<string, { id: string[]; name: string; area: number }>();
  const twice = new Set<string>();
  for (const room of rooms) {
    const named = Object.values(doc.spaces).find((s) => pointInPolygon(s.anchor, room.polygon));
    const note = Object.values(doc.notes).find((n) => pointInPolygon(n.position, room.polygon));
    const name = named?.name ?? note?.text;
    if (name === undefined) continue;
    const key = plain(name);
    if (found.has(key)) twice.add(key);
    found.set(key, { id: named ? [named.id] : [], name, area: room.area_m2 });
  }
  for (const key of twice) found.delete(key);
  return found;
}
