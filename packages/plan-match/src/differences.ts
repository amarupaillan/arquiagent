import type { Equipment, Fact, Opening } from "@arquiagent/ops-schema";
import {
  capital,
  ceilingHeightAt,
  classifyEquipment,
  type Doc,
  interiorRooms,
  nameOf,
} from "@arquiagent/plan-core";
import { type Placement, SAME, SAME_WALL_MM, SURE, surveyedRoom } from "./fit.ts";
import { dist, dot, mid, place, type Point, type Pose, scale, sub, turnOf } from "./geometry.ts";
import {
  errorOf,
  facing,
  type Hole,
  isMeasured,
  type RoomView,
  roomsOf,
  type Side,
  together,
} from "./room.ts";

/** A door or a window further than this, along its wall, is another one. [P] */
const SAME_HOLE_MM = 600;
const SAME_PIECE_MM = 1000;
/** Nobody moves a drawing for less than this. */
const MIN_MM = 20;
/** Equipment is not leaned with precision, and it moves when it is cleaned. */
const MIN_PIECE_MM = 50;

/** What accepting does. Always where things are in the plan: `propose` turns it into operations. */
export type Change =
  | { readonly kind: "wall"; readonly id: string; readonly by: Point }
  | {
      readonly kind: "opening";
      /** Without it, it is a new one. */
      readonly id?: string;
      readonly wall: string;
      readonly center?: Point;
      readonly patch: Partial<
        Pick<Opening, "width" | "type" | "swing" | "hinge" | "sill" | "head">
      >;
      readonly facts: Readonly<Record<string, Fact>>;
    }
  | {
      readonly kind: "equipment";
      readonly id?: string;
      readonly piece: Pick<Equipment, "position" | "rotation" | "footprint"> &
        Partial<Pick<Equipment, "label" | "catalog_id" | "height" | "base_z">>;
      readonly facts: Readonly<Record<string, Fact>>;
    }
  | {
      readonly kind: "ceiling";
      readonly height: number;
      /** null: the plan has a single room, so it is the height of the whole plan. */
      readonly polygon: readonly Point[] | null;
      readonly fact: Fact | null;
    };

export interface Choice {
  readonly text: string;
  readonly changes: readonly Change[];
}

export interface Difference {
  readonly id: string;
  readonly kind: "wall" | "shape" | "opening" | "equipment" | "ceiling";
  /** `missing`: the plan has it and the survey did not see it, which does not mean it is not there. */
  readonly how: "changed" | "added" | "missing" | "filled";
  /** `maybe`: it could be the error of the survey. It is told apart and proposes nothing. */
  readonly sure: "clear" | "maybe";
  readonly text: string;
  /** One standard deviation of what `text` says. null: it is not a measure. */
  readonly error_mm: number | null;
  /** The plan says that somebody measured it, and the survey is only a camera. */
  readonly against_measured: boolean;
  /** Where to point at, over the plan. */
  readonly at: Point;
  /** Ids in the plan and in the survey. */
  readonly plan: readonly string[];
  readonly survey: readonly string[];
  /** Empty: nothing to accept. More than one: the person chooses which. */
  readonly choices: readonly Choice[];
}

/** "8 mm", "12 cm", "2,60 m". A camera does not see tenths. */
export function say(mm: number): string {
  const value = Math.abs(mm);
  if (value < 10) return `${Math.round(value)} mm`;
  if (value < 995) return `${Math.round(value / 10)} cm`;
  return `${(value / 1000).toFixed(2).replace(".", ",")} m`;
}

interface Pair {
  readonly s: number;
  readonly p: number;
  readonly off: number;
  readonly error: number;
  readonly at: Point;
}

/** What is not the same between the survey, put at `placement`, and the plan. It changes nothing. */
export function differencesOf(survey: Doc, plan: Doc, placement: Placement): Difference[] {
  const seen = surveyedRoom(survey);
  const room = roomsOf(plan, "plan").find(({ id }) => id === placement.room);
  if (!seen || !room) return [];
  const poses = [placement.pose, ...placement.slides];
  const pairs = pairSides(seen, room, placement.pose);
  return [
    ...wallDifferences(seen, room, plan, poses, pairs),
    ...shapeDifferences(seen, room, placement.pose, pairs),
    ...holeDifferences(survey, plan, seen, room, poses, pairs),
    ...pieceDifferences(survey, plan, seen, room, poses),
    ...ceilingDifference(survey, plan, seen, room),
  ];
}

const isSame = (off: number, error: number, floor = MIN_MM): boolean =>
  Math.abs(off) <= Math.max(floor, error * SAME);
const isSure = (off: number, error: number): boolean => Math.abs(off) > error * SURE;

/**
 * Which face of the plan is each face of the survey. First the ones that match: a pillar in front of
 * a wall that matches is a pillar, not that wall somewhere else.
 */
function pairSides(seen: RoomView, room: RoomView, pose: Pose): Pair[] {
  const all: (Pair & { shared: number })[] = [];
  seen.sides.forEach((side, s) => {
    const [a, b] = [place(side.a, pose), place(side.b, pose)];
    room.sides.forEach((q, p) => {
      const face = facing(a, b, q, side.error);
      if (!face || Math.abs(face.off) > SAME_WALL_MM) return;
      if (face.shared < Math.min(side.length, q.length) * 0.4) return;
      const middle = (face.from + face.to) / 2;
      const at = { x: q.a.x + q.dir.x * middle, y: q.a.y + q.dir.y * middle };
      const error = together(side.error, q.error);
      all.push({ s, p, off: face.off, error, at, shared: face.shared });
    });
  });
  const tight = ({ off, error }: Pair): boolean => !isSure(off, error);
  const pairs = all.filter(tight);
  const loose = all
    .filter((pair) => !tight(pair))
    .sort((a, b) => b.shared - a.shared || Math.abs(a.off) - Math.abs(b.off));
  for (const pair of loose) {
    if (!pairs.some(({ s, p }) => s === pair.s || p === pair.p)) pairs.push(pair);
  }
  return pairs;
}

const wallName = ({ length }: Side): string => `el muro de ${say(length)}`;
const whichWay = (off: number): string => (off > 0 ? "más adentro" : "más afuera");

function wallDifferences(
  seen: RoomView,
  room: RoomView,
  plan: Doc,
  poses: readonly Pose[],
  pairs: readonly Pair[],
): Difference[] {
  // Among places as good, the one that moves fewer walls. Two are left only if they move as many.
  const each = poses.map((pose) =>
    pairSides(seen, room, pose).filter(({ off, error }) => !isSame(off, error)),
  );
  const fewest = Math.min(...each.map(({ length }) => length));
  const key = (moved: readonly Pair[]): string => moved.map(({ p }) => p).join();
  const cases = [
    ...new Map(
      each.filter(({ length }) => length === fewest).map((moved) => [key(moved), moved]),
    ).values(),
  ];
  const [first = []] = cases;
  const told = new Set(cases.flat().map(({ p }) => p));
  const sharedWalls = new Set(
    interiorRooms(plan)
      .filter(({ id }) => id !== room.id)
      .flatMap(({ wall_ids }) => wall_ids),
  );
  const choiceOf = (moved: readonly Pair[]): Choice => ({
    text: moved
      .map(({ p, off }) => {
        const side = room.sides[p] as Side;
        const next = side.walls.some((id) => sharedWalls.has(id));
        return `Correr ${wallName(side)} ${say(off)} hacia ${off > 0 ? "adentro" : "afuera"}${next ? "; también cambia el recinto de al lado" : ""}`;
      })
      .join(". "),
    changes: moved.flatMap(({ p, off }) => {
      const { walls, inward } = room.sides[p] as Side;
      // Un muro partido en varios no se corre por partes: cada una arrastraría a la otra.
      const [id] = walls;
      return walls.length === 1 && id
        ? [{ kind: "wall" as const, id, by: scale(inward, off) }]
        : [];
    }),
  });
  const about = (moved: readonly Pair[]) => ({
    kind: "wall" as const,
    how: "changed" as const,
    error_mm: Math.max(...moved.map(({ error }) => error)),
    against_measured: moved.some(
      ({ s, p }) => room.sides[p]?.measured === true && seen.sides[s]?.measured === false,
    ),
    at: (moved[0] as Pair).at,
    plan: moved.flatMap(({ p }) => room.sides[p]?.walls ?? []),
    survey: moved.flatMap(({ s }) => seen.sides[s]?.walls ?? []),
  });
  /** One of these walls is off by that, and nothing says which. */
  const either = (all: readonly (readonly Pair[])[]): Difference => {
    const every = all.flat();
    const sure = every.every(({ off, error }) => isSure(off, error));
    const names = [...new Set(every.map(({ p }) => p))].map((p) => wallName(room.sides[p] as Side));
    const [{ off }] = every as [Pair];
    const facts = about(every);
    return {
      ...facts,
      id: `wall:${[...new Set(facts.plan)].join("+")}`,
      sure: sure ? "clear" : "maybe",
      text: `Entre ${names.join(" y ")} hay ${say(off)} ${off > 0 ? "menos" : "más"} que en el plano. No sé cuál está corrido.${sure ? "" : ` ${MEASURE}`}`,
      choices: sure ? all.map(choiceOf).filter(({ changes }) => changes.length > 0) : [],
    };
  };
  const lengths = lengthDifferences(seen, room, pairs, told);
  const single = lengths.flatMap((all) => (all.length === 1 ? all : []));
  const several = lengths.filter((all) => all.length > 1);
  return [
    ...(cases.length > 1 ? [either(cases)] : first.map((pair) => one(pair))),
    ...single.map((pair) => one(pair)),
    ...several.map((all) => either(all.map((pair) => [pair]))),
  ];

  function one(pair: Pair): Difference {
    const side = room.sides[pair.p] as Side;
    const sure = isSure(pair.off, pair.error);
    const choice = choiceOf([pair]);
    return {
      ...about([pair]),
      id: `wall:${side.walls.join("+")}`,
      sure: sure ? "clear" : "maybe",
      text: sure
        ? `${capital(wallName(side))} está ${say(pair.off)} ${whichWay(pair.off)} que en el plano.`
        : `${capital(wallName(side))} puede estar ${say(pair.off)} ${whichWay(pair.off)} que en el plano. ${MEASURE}`,
      choices: sure && choice.changes.length > 0 ? [choice] : [],
    };
  }
}

/**
 * A room that is shorter than in the plan, when putting it in the middle hides it: each end is off by
 * half, and half is within the error. Answers the walls that could be off, one list for each case:
 * the one that explains more lengths, or all of them if there is no such wall.
 */
function lengthDifferences(
  seen: RoomView,
  room: RoomView,
  pairs: readonly Pair[],
  told: ReadonlySet<number>,
): Pair[][] {
  const partner = (s: number): number | undefined => {
    const found = pairs.filter((pair) => pair.s === s);
    return found.length === 1 ? found[0]?.p : undefined;
  };
  const [n, m] = [seen.sides.length, room.sides.length];
  let left = seen.sides.flatMap((side, s): { ends: Pair[] }[] => {
    const p = partner(s);
    const drawn = p === undefined ? undefined : room.sides[p];
    if (p === undefined || !drawn) return [];
    const ends = [-1, 1].map((step) => ({ s: (s + step + n) % n, p: (p + step + m) % m }));
    const off = drawn.length - side.length;
    const error = together(side.lengthError, drawn.lengthError);
    if (isSame(off, error) || ends.some((end) => partner(end.s) !== end.p || told.has(end.p))) {
      return [];
    }
    // In a corner that is not square, a wall that moves changes the other one by another amount.
    if (ends.some((end) => Math.abs(dot(room.sides[end.p]?.dir ?? drawn.dir, drawn.dir)) > 0.1)) {
      return [];
    }
    return [
      {
        ends: ends.map((end): Pair => {
          const wall = room.sides[end.p] as Side;
          return { ...end, off, error, at: mid(wall.a, wall.b) };
        }),
      },
    ];
  });
  const out: Pair[][] = [];
  while (left.length > 0) {
    const count = new Map<number, number>();
    for (const { ends } of left) {
      for (const { p } of ends) count.set(p, (count.get(p) ?? 0) + 1);
    }
    const most = Math.max(...count.values());
    const [case_] = left.filter(({ ends }) => ends.some(({ p }) => count.get(p) === most));
    const guilty = (case_?.ends ?? []).filter(({ p }) => count.get(p) === most);
    out.push(guilty);
    const ids = new Set(guilty.map(({ p }) => p));
    left = left.filter(({ ends }) => !ends.some(({ p }) => ids.has(p)));
  }
  return out;
}

const MEASURE = "Está dentro de lo que se puede equivocar la cámara: mídalo con huincha.";

/** Faces that are only in one of the two: a pillar, a recess, a wall that was closed. */
function shapeDifferences(
  seen: RoomView,
  room: RoomView,
  pose: Pose,
  pairs: readonly Pair[],
): Difference[] {
  const only = (sides: readonly Side[], paired: ReadonlySet<number>, other: readonly Side[]) =>
    runs(sides, (side, i) => !paired.has(i) && side.length > Math.max(100, side.error * SURE)).map(
      (run) => ({ run, size: Math.max(...run.map(({ length }) => length)), other }),
    );
  const extra = only(seen.sides, new Set(pairs.map(({ s }) => s)), room.sides).map(
    ({ run, size }): Difference => ({
      id: `shape:survey:${run.flatMap(({ walls }) => walls).join("+")}`,
      kind: "shape",
      how: "added",
      sure: "clear",
      text: `Aquí hay un quiebre de muro o un pilar, de hasta ${say(size)}, que el plano no tiene. Dibújelo a mano.`,
      error_mm: Math.max(...run.map(({ error }) => error)),
      against_measured: false,
      at: place(middleOf(run), pose),
      plan: [],
      survey: run.flatMap(({ walls }) => walls),
      choices: [],
    }),
  );
  const missing = only(room.sides, new Set(pairs.map(({ p }) => p)), seen.sides).map(
    ({ run, size }): Difference => ({
      id: `shape:plan:${run.flatMap(({ walls }) => walls).join("+")}`,
      kind: "shape",
      how: "missing",
      sure: "maybe",
      text: `El plano tiene aquí un quiebre de muro, de hasta ${say(size)}, que el levantamiento no muestra. ¿Todavía está?`,
      error_mm: null,
      against_measured: false,
      at: middleOf(run),
      plan: run.flatMap(({ walls }) => walls),
      survey: [],
      choices: [],
    }),
  );
  return [...extra, ...missing];
}

const middleOf = (run: readonly Side[]): Point =>
  mid((run[0] as Side).a, (run[run.length - 1] as Side).b);

/** Groups the ones that come one after the other, also across the end of the list. */
function runs(sides: readonly Side[], pick: (side: Side, i: number) => boolean): Side[][] {
  const picked = sides.map(pick);
  const start = picked.indexOf(false) + 1;
  const out: Side[][] = [];
  let open = false;
  for (let k = 0; k < sides.length; k += 1) {
    const i = (start + k) % sides.length;
    const side = sides[i] as Side;
    if (!picked[i]) open = false;
    else if (open) out[out.length - 1]?.push(side);
    else {
      out.push([side]);
      open = true;
    }
  }
  return out;
}

const HOLE_NAMES = { door: "una puerta", window: "una ventana", pass: "un paso" } as const;

function holeDifferences(
  survey: Doc,
  plan: Doc,
  seen: RoomView,
  room: RoomView,
  poses: readonly Pose[],
  pairs: readonly Pair[],
): Difference[] {
  const [pose] = poses as [Pose];
  const hostsOf = (hole: Hole): number[] =>
    pairs.filter(({ s }) => s === hole.side).map(({ p }) => p);
  const along = (s: Hole, p: Hole, at: Pose): number => {
    const { dir } = room.sides[p.side] as Side;
    return dot(sub(place(s.center, at), p.center), dir);
  };
  const near = seen.holes
    .flatMap((s) =>
      room.holes
        .filter((p) => hostsOf(s).includes(p.side))
        .map((p) => ({ s, p, off: along(s, p, pose) })),
    )
    .filter(({ off }) => Math.abs(off) <= SAME_HOLE_MM)
    .sort((a, b) => Math.abs(a.off) - Math.abs(b.off));
  const taken = new Map<Hole, Hole>();
  for (const { s, p } of near) {
    if (!taken.has(s) && ![...taken.values()].includes(p)) taken.set(s, p);
  }
  const out: Difference[] = [];
  for (const s of seen.holes) {
    const real = survey.openings[s.id] as Opening;
    const p = taken.get(s);
    if (p)
      out.push(
        ...changedHole(
          survey,
          plan,
          s,
          p,
          room,
          poses.map((at) => along(s, p, at)),
        ),
      );
    else {
      const center = place(s.center, pose);
      const wall = hostsOf(s)
        .flatMap((i) => room.sides[i]?.walls ?? [])
        .find((id) => holds(plan, id, center, s.width));
      const from = survey.walls[real.wall_id];
      // Con un muro que nadie sabe dónde está, el lugar exacto tampoco se sabe.
      const moves = poses.some((at) => dist(place(s.center, at), center) > s.error * SAME);
      const patch = wall && from ? likeIn(plan, wall, from, real, pose) : null;
      out.push({
        id: `opening:survey:${s.id}`,
        kind: "opening",
        how: "added",
        sure: "clear",
        text: `En el plano no está ${HOLE_NAMES[s.type]} de ${say(s.width)}.${wall ? "" : " No encontré el muro del plano que le toca: agréguela a mano."}${moves ? " Revise su lugar después de decidir los muros." : ""}`,
        error_mm: s.error,
        against_measured: false,
        at: center,
        plan: [],
        survey: [s.id],
        choices:
          wall && patch
            ? [
                {
                  text: `Agregar ${HOLE_NAMES[s.type]}`,
                  changes: [{ kind: "opening", wall, center, patch, facts: factsOf(survey, s.id) }],
                },
              ]
            : [],
      });
    }
  }
  for (const p of room.holes) {
    if ([...taken.values()].includes(p) || plan.openings[p.id]?.state === "new") continue;
    out.push(missing("opening", p.id, p.center, plan));
  }
  return out;
}

const missing = (kind: "opening" | "equipment", id: string, at: Point, plan: Doc): Difference => ({
  id: `${kind}:plan:${id}`,
  kind,
  how: "missing",
  sure: "maybe",
  text: `El plano tiene aquí ${nameOf(plan, id)} y el levantamiento no lo muestra. ¿No está, o quedó tapado?`,
  error_mm: null,
  against_measured: false,
  at,
  plan: [id],
  survey: [],
  choices: [],
});

const factsOf = (doc: Doc, id: string): Record<string, Fact> =>
  Object.fromEntries(
    Object.entries(doc.facts).flatMap(([key, fact]) =>
      key.startsWith(`${id}.`) ? [[key.slice(id.length + 1), fact]] : [],
    ),
  );

function holds(plan: Doc, id: string, center: Point, width: number): boolean {
  const wall = plan.walls[id];
  if (!wall) return false;
  const length = dist(wall.a, wall.b);
  const at = dot(sub(center, wall.a), scale(sub(wall.b, wall.a), 1 / length));
  return at - width / 2 > -SAME_HOLE_MM / 2 && at + width / 2 < length + SAME_HOLE_MM / 2;
}

/** The same opening, said from the wall of the plan, that may run the other way. */
function likeIn(plan: Doc, id: string, from: { a: Point; b: Point }, real: Opening, pose: Pose) {
  const wall = plan.walls[id];
  if (!wall) return null;
  const { width, type, swing, hinge, sill, head } = real;
  const back = dot(sub(wall.b, wall.a), sub(place(from.b, pose), place(from.a, pose))) < 0;
  const other = { left: "right", right: "left", double: "double" } as const;
  return {
    width,
    type,
    ...(swing ? { swing: back ? other[swing] : swing } : {}),
    ...(hinge ? { hinge: back ? (hinge === "start" ? "end" : "start") : hinge } : {}),
    ...(sill === undefined ? {} : { sill }),
    ...(head === undefined ? {} : { head }),
  } as const;
}

function changedHole(
  survey: Doc,
  plan: Doc,
  s: Hole,
  p: Hole,
  room: RoomView,
  offs: readonly number[],
): Difference[] {
  const real = survey.openings[s.id] as Opening;
  const drawn = plan.openings[p.id] as Opening;
  const { dir } = room.sides[p.side] as Side;
  const error = together(s.error, p.error);
  // Si una de las posiciones posibles lo deja en su lugar, no está corrido.
  const off = offs.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  const name = capital(nameOf(plan, p.id));
  const facts = factsOf(survey, s.id);
  const said: { off: number; error: number; text: string; field: string }[] = [];
  const patch: Partial<Pick<Opening, "width" | "type" | "sill" | "head">> = {};
  const used: Record<string, Fact> = {};
  const keep = (field: string): void => {
    const fact = facts[field];
    if (fact) used[field] = fact;
  };
  let center: Point | undefined;
  if (!isSame(off, error)) {
    said.push({ off, error, text: `está corrida ${say(off)}`, field: "offset" });
    center = { x: p.center.x + dir.x * off, y: p.center.y + dir.y * off };
    keep("offset");
  }
  const compare = (field: "width" | "sill" | "head", word: string): void => {
    const [now, then] = [real[field], drawn[field]];
    if (now === undefined || then === undefined) return;
    const sum = together(
      errorOf(survey, `${s.id}.${field}`, "survey"),
      errorOf(plan, `${p.id}.${field}`, "plan"),
    );
    if (isSame(now - then, sum)) return;
    said.push({
      off: now - then,
      error: sum,
      text: `${word} ${say(now)} y no ${say(then)}`,
      field,
    });
    patch[field] = now;
    keep(field);
  };
  compare("width", "mide de ancho");
  if (real.type === "window") compare("sill", "parte a");
  compare("head", "llega a");
  const base = {
    kind: "opening" as const,
    at: p.center,
    plan: [p.id],
    survey: [s.id],
  };
  const out: Difference[] = [];
  const change = (extra: Partial<Change & { kind: "opening" }>): Change => ({
    kind: "opening",
    id: p.id,
    wall: drawn.wall_id,
    patch: {},
    facts: {},
    ...extra,
  });
  if (said.length > 0) {
    const sure = said.some((item) => isSure(item.off, item.error));
    out.push({
      ...base,
      id: `opening:both:${p.id}`,
      how: "changed",
      sure: sure ? "clear" : "maybe",
      text: `${name}: ${said.map(({ text }) => text).join("; ")}.${sure ? "" : ` ${MEASURE}`}`,
      error_mm: Math.max(...said.map((item) => item.error)),
      against_measured: said.some(
        ({ field }) =>
          isMeasured(plan, `${p.id}.${field}`) && !isMeasured(survey, `${s.id}.${field}`),
      ),
      choices: sure
        ? [
            {
              text: "Dejarla como en el levantamiento",
              changes: [change({ ...(center ? { center } : {}), patch, facts: used })],
            },
          ]
        : [],
    });
  }
  if (real.type !== drawn.type) {
    out.push({
      ...base,
      id: `opening:type:${p.id}`,
      how: "changed",
      sure: "clear",
      text: `En el plano es ${HOLE_NAMES[drawn.type]} y en el levantamiento, ${HOLE_NAMES[real.type]}.`,
      error_mm: null,
      against_measured: false,
      choices: [{ text: "Cambiarla", changes: [change({ patch: { type: real.type } })] }],
    });
  }
  const filled = (["sill", "head"] as const).filter(
    (field) =>
      drawn[field] === undefined &&
      real[field] !== undefined &&
      (field === "head" || real.type === "window"),
  );
  if (filled.length > 0) {
    const words = { sill: "parte a", head: "llega a" };
    out.push({
      ...base,
      id: `opening:fill:${p.id}`,
      how: "filled",
      sure: "clear",
      text: `${name}: el plano no dice su altura. ${capital(filled.map((field) => `${words[field]} unos ${say(real[field] ?? 0)}`).join(" y "))}.`,
      error_mm: Math.max(...filled.map((field) => errorOf(survey, `${s.id}.${field}`, "survey"))),
      against_measured: false,
      choices: [
        {
          text: "Completar la altura",
          changes: [
            change({
              patch: Object.fromEntries(filled.map((field) => [field, real[field]])),
              facts: Object.fromEntries(
                filled.flatMap((field) => (facts[field] ? [[field, facts[field]]] : [])),
              ),
            }),
          ],
        },
      ],
    });
  }
  return out;
}

function pieceDifferences(
  survey: Doc,
  plan: Doc,
  seen: RoomView,
  room: RoomView,
  poses: readonly Pose[],
): Difference[] {
  const [pose] = poses as [Pose];
  const general = Math.max(...seen.sides.map(({ error }) => error));
  const near = seen.pieces
    .flatMap((s) =>
      room.pieces.map((p) => {
        const kinds = [classifyEquipment(s), classifyEquipment(p)];
        const off = Math.min(...poses.map((at) => dist(place(s.position, at), p.position)));
        const limit = kinds[0] !== "unknown" && kinds[0] === kinds[1] ? SAME_PIECE_MM : 300;
        return { s, p, off, limit };
      }),
    )
    .filter(({ off, limit }) => off <= limit)
    .sort((a, b) => b.limit - a.limit || a.off - b.off);
  const taken = new Map<string, { p: Equipment; off: number }>();
  const used = new Set<string>();
  for (const { s, p, off } of near) {
    if (taken.has(s.id) || used.has(p.id)) continue;
    taken.set(s.id, { p, off });
    used.add(p.id);
  }
  const degrees = (pose.angle * 180) / Math.PI;
  const out = seen.pieces.flatMap((s): Difference[] => {
    const at = place(s.position, pose);
    const rotation = turnOf(s.rotation + degrees);
    const found = taken.get(s.id);
    const facts = factsOf(survey, s.id);
    const sizeError = errorOf(survey, `${s.id}.footprint.w`, "survey");
    if (!found) {
      const { label, catalog_id, height, base_z, footprint } = s;
      return [
        {
          id: `equipment:survey:${s.id}`,
          kind: "equipment",
          how: "added",
          sure: "clear",
          text: `Hay un equipo que el plano no tiene: ${nameOf(survey, s.id)}, de ${say(footprint.w)} por ${say(footprint.d)}.`,
          error_mm: sizeError,
          against_measured: false,
          at,
          plan: [],
          survey: [s.id],
          choices: [
            {
              text: "Agregarlo",
              changes: [
                {
                  kind: "equipment",
                  piece: {
                    position: at,
                    rotation,
                    footprint,
                    label,
                    ...(catalog_id ? { catalog_id } : {}),
                    ...(height === undefined ? {} : { height }),
                    ...(base_z === undefined ? {} : { base_z }),
                  },
                  facts,
                },
              ],
            },
          ],
        },
      ];
    }
    const { p, off } = found;
    const error = together(Math.max(sizeError, general), errorOf(plan, `${p.id}.position`, "plan"));
    if (isSame(off, error, MIN_PIECE_MM)) return [];
    const sure = isSure(off, error);
    const name = capital(nameOf(plan, p.id));
    return [
      {
        id: `equipment:both:${p.id}`,
        kind: "equipment",
        how: "changed",
        sure: sure ? "clear" : "maybe",
        text: sure
          ? `${name}: está a ${say(off)} de donde lo muestra el plano.`
          : `${name}: puede estar a ${say(off)} de donde lo muestra el plano. ${MEASURE}`,
        error_mm: error,
        against_measured: false,
        at: p.position,
        plan: [p.id],
        survey: [s.id],
        choices: sure
          ? [
              {
                text: "Moverlo",
                changes: [
                  {
                    kind: "equipment",
                    id: p.id,
                    // El tamaño del plano se queda: puede venir de la ficha.
                    piece: { position: at, rotation, footprint: p.footprint },
                    facts: {},
                  },
                ],
              },
            ]
          : [],
      },
    ];
  });
  for (const p of room.pieces) {
    if (used.has(p.id) || p.state === "new") continue;
    out.push(missing("equipment", p.id, p.position, plan));
  }
  return out;
}

function ceilingDifference(survey: Doc, plan: Doc, seen: RoomView, room: RoomView): Difference[] {
  const now = survey.level.ceiling_h;
  const spot = room.sides[0];
  if (now === undefined || !spot) return [];
  const probe = {
    x: mid(spot.a, spot.b).x + spot.inward.x * 100,
    y: mid(spot.a, spot.b).y + spot.inward.y * 100,
  };
  const then = ceilingHeightAt(plan, probe);
  const fact = survey.facts["level.ceiling_h"] ?? null;
  const alone = interiorRooms(plan).length === 1;
  const error = together(
    errorOf(survey, "level.ceiling_h", "survey"),
    then === undefined ? 0 : errorOf(plan, "level.ceiling_h", "plan"),
  );
  const base = {
    id: "ceiling",
    kind: "ceiling" as const,
    error_mm: error,
    at: probe,
    plan: [],
    survey: [],
  };
  const choice = (text: string): Choice => ({
    text,
    changes: [{ kind: "ceiling", height: now, polygon: alone ? null : room.polygon, fact }],
  });
  if (then === undefined) {
    return [
      {
        ...base,
        how: "filled",
        sure: "clear",
        text: `El plano no dice el alto del cielo. Mide unos ${say(now)}.`,
        against_measured: false,
        choices: [choice("Completar el alto")],
      },
    ];
  }
  if (isSame(now - then, error)) return [];
  const sure = isSure(now - then, error);
  // Un cielo dibujado puede ser inclinado: cambiarle un solo número lo echaría a perder.
  const drawn = Object.keys(plan.ceilings).length > 0;
  return [
    {
      ...base,
      how: "changed",
      sure: sure ? "clear" : "maybe",
      text: `El cielo está a ${say(now)} y el plano dice ${say(then)}.${sure ? "" : ` ${MEASURE}`}${sure && drawn ? " Cámbielo a mano: el plano tiene un cielo dibujado." : ""}`,
      against_measured:
        isMeasured(plan, "level.ceiling_h") && !isMeasured(survey, "level.ceiling_h"),
      choices: sure && !drawn ? [choice("Cambiar el alto")] : [],
    },
  ];
}
