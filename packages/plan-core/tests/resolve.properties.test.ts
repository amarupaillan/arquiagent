import type { Op } from "@arquiagent/ops-schema";
import { Command, type Direction, type View } from "@arquiagent/plan-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  apply,
  BLOCKING_CODES,
  canonicalJson,
  type Doc,
  invert,
  resolveCommand,
  type UndoToken,
  validate,
} from "../src/index.ts";
import { pointInPolygon } from "../src/geometry.ts";
import { interiorRooms } from "../src/interior.ts";
import { build, fixture, FIXTURE_NAMES, pt } from "./helpers.ts";

const RUN = { seed: 20261222, numRuns: 400 } as const;

/** Los tres planos de ejemplo, con algo más adentro para que haya de todo que mover. */
const DOCS: Record<string, Doc> = Object.fromEntries(
  FIXTURE_NAMES.map((name) => [
    name,
    build(
      [
        {
          op: "soffit.add",
          id: "sx",
          polygon: [pt(500, 1500), pt(1700, 1500), pt(1700, 1800), pt(500, 1800)],
          drop: 200,
        },
        {
          op: "equipment.place",
          id: "ex",
          label: "mesón de trabajo",
          footprint: { w: 700, d: 500 },
          position: pt(1500, 1200),
          rotation: 0,
        },
        { op: "opening.add", id: "vx", wall_id: "w2", offset: 1800, width: 600, type: "window" },
      ],
      fixture(name),
    ),
  ]),
);
const COLLECTIONS = [
  "walls",
  "openings",
  "spaces",
  "ceilings",
  "soffits",
  "equipment",
  "elements",
] as const;
const idsOf = (doc: Doc, names: readonly (typeof COLLECTIONS)[number][] = COLLECTIONS): string[] =>
  names.flatMap((name) => Object.keys(doc[name]).sort());

const CLOCKWISE = ["right", "down", "left", "up"] as const;
const CORNERS = ["top_left", "top_right", "bottom_right", "bottom_left"] as const;
const DIMENSIONS = [
  "width",
  "depth",
  "height",
  "thickness",
  "length",
  "drop",
  "sill",
  "head",
] as const;

const docName = fc.constantFrom(...FIXTURE_NAMES);
const direction = fc.constantFrom<Direction>(...CLOCKWISE);
const mm = fc.oneof(fc.integer({ min: 1, max: 3000 }), fc.constantFrom(10, 50, 100, 500, 1000));
const maybe = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> =>
  fc.option(arb, { nil: undefined });

/** Quita las llaves sin valor: el contrato no las acepta. */
const command = (value: object): Command =>
  Command.parse(JSON.parse(JSON.stringify(value)) as unknown);

function snapArb(ids: string[], walls: string[]): fc.Arbitrary<Command> {
  const wall = fc.constantFrom(...walls);
  const target = fc.oneof(
    wall.map((wall_id) => ({ kind: "wall", wall_id })),
    fc.record({ where: maybe(fc.constantFrom(...CORNERS)), wall_a: maybe(wall) }).map((corner) => ({
      kind: "corner",
      ...(corner.where === undefined ? { wall_a: corner.wall_a } : { where: corner.where }),
    })),
    fc.constantFrom(...ids).map((id) => ({ kind: "piece", id })),
    fc
      .tuple(fc.integer({ min: 500, max: 3000 }), fc.integer({ min: 500, max: 2500 }))
      .map(([x, y]) => ({ kind: "point", at: { x, y } })),
  );
  return fc
    .record({
      id: fc.constantFrom(...ids),
      target,
      gap: maybe(fc.constantFrom(0, 20, 50, 300)),
      angle: maybe(fc.constantFrom(-45, 30, 45, 90, 180)),
      how: maybe(fc.constantFrom("rotated", "diagonal")),
    })
    .map((fields) => command({ verb: "snap_to", ...fields }));
}

function commandArb(doc: Doc): fc.Arbitrary<Command> {
  const ids = idsOf(doc);
  const id = fc.constantFrom(...ids);
  const walls = idsOf(doc, ["walls"]);
  const pieces = idsOf(doc, ["openings", "soffits", "equipment", "elements"]);
  return fc.oneof(
    { weight: 4, arbitrary: moveArb(ids) },
    { weight: 4, arbitrary: snapArb(pieces, walls) },
    {
      weight: 4,
      arbitrary: fc
        .record({
          id,
          at: fc.record({
            x: fc.integer({ min: -500, max: 6000 }),
            y: fc.integer({ min: -500, max: 5000 }),
          }),
          rotation: maybe(fc.constantFrom(0, 30, 90, -90, 180)),
          magnet: maybe(fc.constant(false)),
        })
        .map((fields) => command({ verb: "move_to", ...fields })),
    },
    {
      weight: 2,
      arbitrary: fc
        .record({ id, with_id: id, axis: maybe(fc.constantFrom("center", "x", "y")) })
        .map((fields) => command({ verb: "align", ...fields })),
    },
    {
      weight: 2,
      arbitrary: fc
        .record({ id, by_deg: fc.constantFrom(-90, 15, 45, 90, 180) })
        .map((fields) => command({ verb: "rotate", ...fields })),
    },
    {
      weight: 4,
      arbitrary: fc
        .record({ id, dimension: fc.constantFrom(...DIMENSIONS), mm, keep: maybe(direction) })
        .map((fields) => command({ verb: "resize", ...fields })),
    },
    fc
      .record({
        ids: fc.uniqueArray(fc.constantFrom(...pieces), { minLength: 2, maxLength: 4 }),
        along: maybe(fc.constantFrom(...walls)),
      })
      .map((fields) => command({ verb: "distribute", ...fields })),
    id.map((value) => command({ verb: "delete", id: value })),
    fc
      .record({ id, state: fc.constantFrom("existing", "new", "demolish") })
      .map((fields) => command({ verb: "set_state", ...fields })),
    fc
      .record({ id, edge: fc.constantFrom("square", "chamfer", "round"), mm: maybe(mm) })
      .map((fields) => command({ verb: "set_edge", ...fields })),
    id.map((value) => command({ verb: "replace", id: value, label: "mesón" })),
    {
      weight: 2,
      arbitrary: fc
        .record({
          id: fc.constantFrom(...idsOf(doc, ["equipment"]), ...ids),
          part: fc.constantFrom("legs", "legs", "shelf", "splashback"),
          on: fc.boolean(),
          hold: maybe(
            fc.oneof(
              fc.constant({ kind: "base" }),
              fc.record({ kind: fc.constant("wall"), wall_id: maybe(fc.constantFrom(...walls)) }),
            ),
          ),
        })
        .map((fields) => command({ verb: "set_part", ...fields })),
    },
    fc
      .record({
        space_id: maybe(fc.constantFrom(...idsOf(doc, ["spaces"]))),
        h: fc.integer({ min: 1800, max: 4000 }),
        to: maybe(fc.record({ h: fc.integer({ min: 1800, max: 4000 }), direction })),
      })
      .map((fields) => command({ verb: "set_ceiling", ...fields })),
    { weight: 3, arbitrary: addWallArb(doc, walls) },
  );
}

const addWallArb = (doc: Doc, walls: string[]): fc.Arbitrary<Command> =>
  fc
    .record({
      at: fc.oneof(
        fc.record({
          kind: fc.constant("beside"),
          wall_id: fc.constantFrom(...walls),
          gap: fc.integer({ min: 100, max: 4000 }),
        }),
        fc.record({
          kind: fc.constant("middle"),
          space_id: maybe(fc.constantFrom(...idsOf(doc, ["spaces"]))),
        }),
        fc.record({
          kind: fc.constant("point"),
          at: fc.record({
            x: fc.integer({ min: -200, max: 6000 }),
            y: fc.integer({ min: -200, max: 5000 }),
          }),
        }),
      ),
      run: maybe(fc.constantFrom("across", "away")),
      length: maybe(fc.integer({ min: 300, max: 4000 })),
      from: maybe(direction),
      thickness: maybe(fc.constantFrom(75, 100, 150, 200)),
    })
    .map((fields) => command({ verb: "add_wall", ...fields }));

const moveArb = (ids: string[]): fc.Arbitrary<Command> =>
  fc
    .record({ id: fc.constantFrom(...ids), direction, mm })
    .map((fields) => command({ verb: "move_by", ...fields }));

const planView = (rotation_deg: number): View => ({ kind: "plan", rotation_deg });
/** Cámara al medio del plano, mirando de frente (0) o desde arriba, girada en cuartos de vuelta. */
const sceneView = (quarter: number, steep: boolean): View => {
  const [dx, dy] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ][quarter % 4] as [number, number];
  const target = { x: 1700, y: 1500, z: steep ? 0 : 1200 };
  const position = { x: target.x - dx * 900, y: target.y - dy * 900, z: steep ? 6000 : 1600 };
  return { kind: "scene", camera: { position, target, fov_deg: 60 } };
};
const viewArb: fc.Arbitrary<View> = fc.oneof(
  fc.constantFrom(0, 90, 180, -90, 30).map(planView),
  fc.tuple(fc.nat({ max: 3 }), fc.boolean()).map(([q, steep]) => sceneView(q, steep)),
);

const caseArb = (pick: (doc: Doc) => fc.Arbitrary<Command>) =>
  docName.chain((name) => fc.record({ name: fc.constant(name), command: pick(DOCS[name] as Doc) }));

function applied(doc: Doc, ops: Op[] | UndoToken): Doc {
  const result = Array.isArray(ops) ? apply(doc, ops) : apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Comparación con tolerancia: ida y vuelta suma y resta, y deja ruido de coma flotante. */
function expectSame(a: Doc, b: Doc): void {
  const rounded = (doc: Doc): string =>
    canonicalJson(
      JSON.parse(
        JSON.stringify(doc, (_, value: unknown) =>
          typeof value === "number" ? Math.round(value * 1e4) / 1e4 + 0 : value,
        ),
      ) as Doc,
    );
  expect(rounded(a)).toBe(rounded(b));
}

/**
 * El punto que identifica un recinto se corre si un muro le pasa por encima, y no vuelve: lo que
 * importa es que siga en el mismo recinto.
 */
function anchored(doc: Doc): Doc {
  const copy = JSON.parse(JSON.stringify(doc)) as Doc;
  for (const space of Object.values(copy.spaces)) {
    const room = interiorRooms(doc).find(({ polygon }) => pointInPolygon(space.anchor, polygon));
    if (room?.polygon[0]) space.anchor = room.polygon[0];
  }
  return copy;
}

const blocking = (doc: Doc): Set<string> =>
  new Set(
    validate(doc)
      .filter((warning) => BLOCKING_CODES.has(warning.code))
      .map((warning) => `${warning.code} ${warning.ids.join("|")}`),
  );

describe("propiedades de resolveCommand", () => {
  it("lo que devuelve se aplica, no deja problemas nuevos y se deshace exacto", () => {
    const kinds = { ops: 0, question: 0, error: 0 };
    fc.assert(
      fc.property(caseArb(commandArb), viewArb, ({ name, command }, view) => {
        const doc = DOCS[name] as Doc;
        const before = canonicalJson(doc);
        const resolved = resolveCommand(doc, command, view);
        expect(canonicalJson(doc)).toBe(before);
        kinds[resolved.kind] += 1;
        if (resolved.kind === "error") {
          expect(resolved.message).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s);
          return;
        }
        if (resolved.kind === "question") {
          expect(resolved.text).toContain("¿");
          expect(resolved.options.length).toBeGreaterThan(0);
          for (const option of resolved.options) Command.parse(option.command);
          return;
        }
        expect(resolved.said).toMatch(/^[A-ZÁÉÍÓÚÑ].*\.$/s);
        expect(resolved.said).not.toMatch(/undefined|NaN|\bde el\b|\ba el\b/);
        const after = applied(doc, resolved.ops);
        const known = blocking(doc);
        expect([...blocking(after)].filter((key) => !known.has(key))).toEqual([]);
        const inverse = invert(doc, resolved.ops);
        if (!inverse.ok) throw new Error(inverse.error.message);
        expect(canonicalJson(applied(after, inverse.value))).toBe(before);
      }),
      { ...RUN, numRuns: 1500 },
    );
    // Si casi todo diera error, la propiedad no probaría nada.
    expect(kinds.ops).toBeGreaterThan(500);
  });

  it("mover a la derecha y luego lo mismo a la izquierda deja el plano original", () => {
    let count = 0;
    fc.assert(
      fc.property(
        caseArb((doc) => moveArb(idsOf(doc))),
        viewArb,
        ({ name, command }, view) => {
          const doc = DOCS[name] as Doc;
          if (command.verb !== "move_by") return;
          const there = resolveCommand(doc, command, view);
          if (there.kind !== "ops" || there.said.includes("tope")) return;
          const direction = CLOCKWISE[(CLOCKWISE.indexOf(command.direction) + 2) % 4] as Direction;
          const middle = applied(doc, there.ops);
          const back = resolveCommand(middle, { ...command, direction }, view);
          if (back.kind !== "ops") throw new Error(JSON.stringify(back));
          expectSame(anchored(applied(middle, back.ops)), anchored(doc));
          count += 1;
        },
      ),
      RUN,
    );
    expect(count).toBeGreaterThan(100);
  });

  it("pegar dos veces es lo mismo que pegar una", () => {
    let count = 0;
    fc.assert(
      fc.property(
        caseArb((doc) =>
          snapArb(
            idsOf(doc, ["openings", "soffits", "equipment", "elements"]),
            idsOf(doc, ["walls"]),
          ),
        ),
        viewArb,
        ({ name, command }, view) => {
          const doc = DOCS[name] as Doc;
          const once = resolveCommand(doc, command, view);
          if (once.kind !== "ops") return;
          const first = applied(doc, once.ops);
          const twice = resolveCommand(first, command, view);
          if (twice.kind !== "ops") throw new Error(JSON.stringify(twice));
          expectSame(applied(first, twice.ops), first);
          count += 1;
        },
      ),
      { ...RUN, numRuns: 800 },
    );
    expect(count).toBeGreaterThan(150);
  });

  it("con el plano girado en pantalla, la dirección equivalente da las mismas operaciones", () => {
    const turned = (value: Command, quarter: number): Command => {
      const turn = <T extends string>(list: readonly T[], item: T): T =>
        list[(list.indexOf(item) + quarter) % 4] as T;
      if (value.verb === "move_by") {
        return { ...value, direction: turn(CLOCKWISE, value.direction) };
      }
      // En un alto, "arriba" es arriba de verdad: no depende de cómo esté girado el plano.
      if (value.verb === "resize" && value.keep && value.dimension !== "height") {
        return { ...value, keep: turn(CLOCKWISE, value.keep) };
      }
      if (value.verb === "set_ceiling" && value.to) {
        return { ...value, to: { ...value.to, direction: turn(CLOCKWISE, value.to.direction) } };
      }
      if (value.verb === "snap_to" && value.target.kind === "corner" && value.target.where) {
        return { ...value, target: { ...value.target, where: turn(CORNERS, value.target.where) } };
      }
      if (value.verb === "add_wall") {
        const run = value.run === "across" ? "away" : "across";
        return {
          ...value,
          ...(value.run && quarter % 2 === 1 ? { run } : {}),
          ...(value.from ? { from: turn(CLOCKWISE, value.from) } : {}),
        };
      }
      return value;
    };
    fc.assert(
      fc.property(
        caseArb(commandArb),
        fc.integer({ min: 1, max: 3 }),
        ({ name, command }, quarter) => {
          const doc = DOCS[name] as Doc;
          const straight = resolveCommand(doc, command, planView(0));
          const other = turned(command, quarter);
          const rotated = resolveCommand(doc, other, planView(quarter * 90));
          expect(rotated.kind).toBe(straight.kind);
          if (straight.kind === "ops" && rotated.kind === "ops") {
            expect(rotated.ops).toEqual(straight.ops);
          }
          // Desde arriba en 3D, con la cámara girada igual, también.
          const scene = resolveCommand(doc, other, sceneView((4 - quarter) % 4, true));
          if (straight.kind === "ops" && scene.kind === "ops") {
            expectSame(applied(doc, scene.ops), applied(doc, straight.ops));
          }
        },
      ),
      { ...RUN, numRuns: 800 },
    );
  });
});
