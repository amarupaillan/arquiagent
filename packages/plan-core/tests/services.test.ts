import type { Op, ServiceKind } from "@arquiagent/ops-schema";
import { type Command, readPlan, type View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  apply,
  canonicalJson,
  type Doc,
  diffDocs,
  invert,
  isProvisional,
  missingFor,
  missingServices,
  needsOf,
  planDrawing,
  planSheet,
  resolveCommand,
  SERVICE_KINDS,
  servicePlace,
  SERVICES,
  validate,
} from "../src/index.ts";
import { build, errorOf, fixture, FIXTURE_NAMES, pt } from "./helpers.ts";
import { installedKitchen } from "./installed-kitchen.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
const FRONT: View = {
  kind: "scene",
  camera: {
    position: { x: 2000, y: 3800, z: 1500 },
    target: { x: 2000, y: 0, z: 1300 },
    fov_deg: 60,
  },
};

/** Cocina de 4 × 4 m a ejes, con una freidora y un lavafondos contra el muro de arriba. */
const kitchen = (): Doc =>
  build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 100 },
    { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 4000), thickness: 100 },
    { op: "wall.add", id: "w3", a: pt(4000, 4000), b: pt(0, 4000), thickness: 100 },
    { op: "wall.add", id: "w4", a: pt(0, 4000), b: pt(0, 0), thickness: 100 },
    place("e1", "Freidora", 1000, 400, 400, 700),
    place("e2", "Lavafondos dos tazas", 2600, 400, 1400, 700),
  ]);

function place(id: string, label: string, x: number, y: number, w: number, d: number): Op {
  return {
    op: "equipment.place",
    id,
    label,
    position: pt(x, y),
    rotation: 0,
    footprint: { w, d },
    height: 900,
  };
}

const onWall = (service: ServiceKind, equipment_ids: string[] = [], id?: string): Op => ({
  op: "service.add",
  ...(id === undefined ? {} : { id }),
  service,
  host: { on: "wall", wall_id: "w1", offset: 1000, side: "left", z: 600 },
  equipment_ids,
});

function run(doc: Doc, command: Command, view = PLAN): { doc: Doc; said: string } {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  return { doc: build(resolved.ops, doc), said: resolved.said };
}
const messageOf = (doc: Doc, command: Command, view = PLAN): string => {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "error") throw new Error(JSON.stringify(resolved));
  return resolved.message;
};

describe("un plano sin instalaciones", () => {
  it.each(FIXTURE_NAMES)("%s se guarda igual que antes", (name) => {
    const doc = fixture(name);
    const after = build([], doc);
    expect(JSON.stringify(after)).toBe(JSON.stringify(doc));
    expect(after).not.toHaveProperty("services");
    expect(after).not.toHaveProperty("floor_levels");
    expect(planDrawing(doc)).not.toHaveProperty("services");
    expect(planDrawing(doc)).not.toHaveProperty("levels");
  });

  it("no abre lleno de avisos por equipos que nadie ha conectado", () => {
    expect(missingServices(kitchen())).toEqual([]);
  });

  it("al borrar el último punto vuelve a quedar como si nunca hubiera habido", () => {
    const doc = build([onWall("gas", ["e1"], "p1")], kitchen());
    expect(build([{ op: "service.delete", id: "p1" }], doc)).not.toHaveProperty("services");
  });
});

describe("puntos de instalaciones", () => {
  it.each(SERVICE_KINDS)("se agrega, se guarda y se vuelve a leer un punto de %s", (service) => {
    const doc = build([onWall(service, ["e1"])], kitchen());
    expect(doc.services?.p1).toMatchObject({ service, equipment_ids: ["e1"] });
    const read = readPlan(JSON.parse(JSON.stringify(doc)));
    expect(read.ok && canonicalJson(read.plan)).toBe(canonicalJson(doc));
    const drawn = planDrawing(doc).services ?? [];
    expect(drawn.map((item) => item.code)).toEqual([SERVICES[service].code]);
  });

  it("se deshace cada cambio y queda idéntico", () => {
    const doc = build([onWall("gas", ["e1"], "p1")], kitchen());
    const steps: Op[][] = [
      [onWall("drain", ["e2"])],
      [{ op: "service.set", id: "p1", patch: { equipment_ids: [] } }],
      [{ op: "service.delete", id: "p1" }],
      [{ op: "equipment.remove", id: "e1" }],
      [{ op: "wall.delete", id: "w1" }],
      [
        {
          op: "equipment.set",
          id: "e1",
          patch: { needs: [{ service: "gas", needed: true }] },
        },
      ],
    ];
    for (const ops of steps) {
      const token = invert(doc, ops);
      if (!token.ok) throw new Error(token.error.message);
      const back = apply(build(ops, doc), token.value);
      expect(back.ok && JSON.stringify(back.value)).toBe(JSON.stringify(doc));
    }
  });

  it("rechaza un punto en un muro que no existe, fuera de él o con un equipo que no está", () => {
    const doc = kitchen();
    const host = { on: "wall", wall_id: "w9", offset: 0, side: "left" } as const;
    expect(errorOf([{ op: "service.add", service: "gas", host }], doc).code).toBe("NOT_FOUND");
    const far = { ...host, wall_id: "w1", offset: 5000 };
    expect(errorOf([{ op: "service.add", service: "gas", host: far }], doc).code).toBe(
      "INVALID_ENTITY",
    );
    expect(errorOf([onWall("gas", ["e9"])], doc).code).toBe("NOT_FOUND");
    expect(errorOf([onWall("gas", ["e1", "e1"])], doc).code).toBe("INVALID_ENTITY");
  });

  it("rechaza una canaleta que no sea de desagüe o que vaya en un muro", () => {
    const run = { to: pt(2000, 2000), width: 200 };
    const floor = { on: "floor", at: pt(1000, 2000) } as const;
    const wall = { on: "wall", wall_id: "w1", offset: 0, side: "left" } as const;
    const gas: Op = { op: "service.add", service: "gas", host: floor, run };
    const up: Op = { op: "service.add", service: "drain", host: wall, run };
    expect([gas, up].map((op) => errorOf([op], kitchen()).code)).toEqual([
      "INVALID_ENTITY",
      "INVALID_ENTITY",
    ]);
  });

  it("mover el equipo conserva la conexión y no mueve el punto", () => {
    const doc = build([onWall("gas", ["e1"], "p1")], kitchen());
    const after = build([{ op: "equipment.move", id: "e1", position: pt(1200, 2000) }], doc);
    expect(after.services).toEqual(doc.services);
    expect(planDrawing(after).services?.[0]?.links).toHaveLength(1);
    expect(planDrawing(doc).services?.[0]?.links).toHaveLength(0);
  });

  it("al borrar el equipo, el punto queda suelto y avisa", () => {
    const doc = build([onWall("gas", ["e1"], "p1")], kitchen());
    const { doc: after, said } = run(doc, { verb: "delete", id: "e1" });
    expect(after.services?.p1?.equipment_ids).toEqual([]);
    expect(said).toContain("el punto de gas quedó suelto");
    expect(planDrawing(after).services?.[0]?.loose).toBe(true);
  });

  it("al borrar un equipo que compartía el punto, no queda suelto", () => {
    const doc = build([onWall("gas", ["e1", "e2"], "p1")], kitchen());
    const { doc: after, said } = run(doc, { verb: "delete", id: "e1" });
    expect(after.services?.p1?.equipment_ids).toEqual(["e2"]);
    expect(said).not.toContain("suelto");
  });

  it("sigue a su muro, y al borrarlo se va con él y lo dice", () => {
    const doc = build([onWall("gas", ["e1"], "p1")], kitchen());
    const before = servicePlace(doc, doc.services?.p1 as never);
    expect(before?.at).toEqual(pt(1000, 50));
    const moved = build([{ op: "wall.move", id: "w1", delta: pt(0, -300) }], doc);
    expect(servicePlace(moved, moved.services?.p1 as never)?.at).toEqual(pt(1000, -250));
    const { doc: gone, said } = run(doc, { verb: "delete", id: "w1" });
    expect(gone).not.toHaveProperty("services");
    expect(said).toContain("con el muro se fue el punto de gas");
  });

  it("si el muro se acorta, se corre hasta su punta y lo dice", () => {
    const doc = build(
      [
        { op: "wall.add", id: "w5", a: pt(0, 6000), b: pt(3000, 6000), thickness: 100 },
        {
          op: "service.add",
          service: "power",
          host: { on: "wall", wall_id: "w5", offset: 2800, side: "left" },
        },
      ],
      kitchen(),
    );
    const result = apply(doc, [{ op: "wall.set", id: "w5", patch: { b: pt(2000, 6000) } }]);
    expect(result.ok && result.value.services?.p1?.host).toMatchObject({ offset: 2000 });
    expect(result.ok && result.notices?.map((item) => item.code)).toEqual(["SERVICE_MOVED"]);
  });

  it("aparece en la comparación entre versiones", () => {
    const doc = kitchen();
    const diff = diffDocs(doc, build([onWall("gas")], doc));
    expect(diff.added).toEqual([{ collection: "services", id: "p1" }]);
  });

  it("no reutiliza el número de un punto borrado", () => {
    const doc = build([onWall("gas")], kitchen());
    const after = build([{ op: "service.delete", id: "p1" }, onWall("drain")], doc);
    expect(Object.keys(after.services ?? {})).toEqual(["p2"]);
  });
});

describe("lo que necesita cada equipo", () => {
  it("lo que se supone por el tipo es provisional", () => {
    const needs = needsOf({ label: "Lavafondos dos tazas" });
    expect(needs.map((need) => need.services)).toEqual([["water_cold"], ["water_hot"], ["drain"]]);
    expect(needs.every(isProvisional)).toBe(true);
  });

  it("una freidora pide gas o electricidad; dicho uno, ya no pide el otro", () => {
    expect(needsOf({ label: "Freidora" })).toEqual([
      { services: ["gas", "power"], basis: "typical" },
    ]);
    expect(needsOf({ label: "Freidora", needs: [{ service: "gas", needed: true }] })).toEqual([
      { services: ["gas"], basis: "stated" },
    ]);
  });

  it("solo deja de ser provisional con una fuente", () => {
    const needs = [
      { service: "gas", needed: true, value: "3/4 pulg.", source: "Ficha del fabricante" },
    ] as const;
    const [need] = needsOf({ label: "Freidora", needs: [...needs] });
    expect(need).toMatchObject({ basis: "sourced", value: "3/4 pulg." });
    expect(need && isProvisional(need)).toBe(false);
  });

  it("no inventa nada para algo que no conoce", () => {
    expect(needsOf({ label: "Mesa de trabajo" })).toEqual([]);
    expect(needsOf({ label: "Cachivache" })).toEqual([]);
  });

  it("avisa lo que falta sin impedir nada", () => {
    const doc = build(
      [
        onWall("water_cold", ["e2"]),
        { op: "equipment.set", id: "e1", patch: { needs: [{ service: "gas", needed: true }] } },
      ],
      kitchen(),
    );
    expect(missingServices(doc).map((item) => item.message)).toEqual([
      "La freidora no tiene gas.",
      "El lavafondos dos tazas no tiene agua caliente.",
      "El lavafondos dos tazas no tiene desagüe.",
    ]);
    expect(validate(doc).filter((item) => item.ids.includes("e1"))).toEqual(
      validate(kitchen()).filter((item) => item.ids.includes("e1")),
    );
  });

  it("un punto que se va a retirar no cuenta, y a un equipo que se bota no le falta nada", () => {
    const doc = build(
      [onWall("gas", ["e1"], "p1"), { op: "service.set", id: "p1", patch: { state: "demolish" } }],
      kitchen(),
    );
    expect(missingFor(doc, "e1")).toHaveLength(1);
    const gone = build([{ op: "equipment.set", id: "e1", patch: { state: "demolish" } }], doc);
    expect(missingFor(gone, "e1")).toEqual([]);
  });

  it("se anota con una orden, y sin fuente dice que es provisional", () => {
    const need = { verb: "set_need", id: "e1", service: "gas", needed: true } as const;
    const first = run(kitchen(), need);
    expect(first.said).toContain("provisional");
    expect(first.doc.equipment.e1?.needs).toEqual([{ service: "gas", needed: true }]);
    const second = run(first.doc, { ...need, value: "1/2 pulg.", source: "Ficha" });
    expect(second.said).not.toContain("provisional");
    const third = run(second.doc, { ...need, needed: false });
    expect(needsOf(third.doc.equipment.e1 as never)).toEqual([
      { services: ["power"], basis: "typical" },
    ]);
  });
});

describe("órdenes sobre puntos", () => {
  it("sin decir dónde, va al muro de atrás del equipo y queda como supuesto", () => {
    const { doc, said } = run(kitchen(), {
      verb: "add_service",
      service: "gas",
      equipment_id: "e1",
    });
    expect(doc.services?.p1).toEqual({
      id: "p1",
      service: "gas",
      host: { on: "wall", wall_id: "w1", offset: 1000, side: "left" },
      equipment_ids: ["e1"],
    });
    expect(doc.facts["p1.host"]).toEqual({ source: "default", sure: "assumed" });
    expect(said).toContain("supuesto");
  });

  it("los servicios de un mismo equipo no caen todos en el mismo lugar", () => {
    let doc = kitchen();
    for (const service of ["water_cold", "water_hot", "drain"] as const) {
      doc = run(doc, { verb: "add_service", service, equipment_id: "e2" }).doc;
    }
    const at = Object.values(doc.services ?? {}).map((point) => servicePlace(doc, point)?.at);
    expect(new Set(at.map((p) => `${p?.x} ${p?.y}`)).size).toBe(3);
    expect(doc.services?.p3?.host.on).toBe("floor");
    expect(missingFor(doc, "e2")).toEqual([]);
  });

  it("no pone dos veces lo mismo a un equipo", () => {
    const command = { verb: "add_service", service: "gas", equipment_id: "e1" } as const;
    expect(messageOf(run(kitchen(), command).doc, command)).toBe("La freidora ya tiene gas.");
  });

  it("tocando un lugar: el muro si está al lado, el piso si no, y la extracción por el cielo", () => {
    const hostOf = (service: ServiceKind, at: { x: number; y: number }) =>
      run(kitchen(), { verb: "add_service", service, at }).doc.services?.p1?.host;
    expect(hostOf("power", pt(2000, 3900))).toMatchObject({ on: "wall", wall_id: "w3" });
    expect(hostOf("drain", pt(2000, 2000))).toEqual({ on: "floor", at: pt(2000, 2000) });
    expect(hostOf("exhaust", pt(2000, 2000))).toEqual({ on: "ceiling", at: pt(2000, 2000) });
  });

  it("un punto tocado sobre un equipo queda conectado a él; en el vacío, suelto", () => {
    const on = run(kitchen(), { verb: "add_service", service: "drain", at: pt(2600, 500) });
    expect(on.doc.services?.p1?.equipment_ids).toEqual(["e2"]);
    const off = run(kitchen(), { verb: "add_service", service: "drain", at: pt(2000, 2500) });
    expect(off.said).toContain("suelto");
    expect(messageOf(kitchen(), { verb: "add_service", service: "drain" })).toContain("Toque");
  });

  it("pone una canaleta, y dice que su medida es un supuesto si no se la dieron", () => {
    const command = { verb: "add_service", service: "drain", at: pt(2000, 2000) } as const;
    const { doc, said } = run(kitchen(), { ...command, channel: { run: "across" } });
    expect(doc.services?.p1).toMatchObject({
      host: { on: "floor", at: pt(1500, 2000) },
      run: { to: pt(2500, 2000), width: 200 },
    });
    expect(said).toContain("supuesto");
    const known = run(kitchen(), {
      ...command,
      channel: { run: "away", length: 2000, width: 300 },
    });
    expect(known.said).not.toContain("supuesto");
    expect(planDrawing(known.doc).services?.[0]?.run).toHaveLength(4);
    expect(messageOf(kitchen(), { ...command, service: "gas", channel: {} })).toContain("desagüe");
  });

  it("conecta y desconecta", () => {
    const doc = build([onWall("gas", [], "p1")], kitchen());
    const link = { verb: "link_service", id: "p1", equipment_id: "e1", on: true } as const;
    const joined = run(doc, link);
    expect(joined.said).toBe("Conecté el punto de gas a la freidora.");
    expect(run(joined.doc, { ...link, on: false }).doc.services?.p1?.equipment_ids).toEqual([]);
  });

  it("se mueve con la mano y con palabras, y deja de ser supuesto", () => {
    const { doc } = run(kitchen(), { verb: "add_service", service: "gas", equipment_id: "e1" });
    const dragged = run(doc, { verb: "move_to", id: "p1", at: pt(1500, 100) }).doc;
    expect(dragged.services?.p1?.host).toMatchObject({ wall_id: "w1", offset: 1500 });
    expect(dragged.facts).not.toHaveProperty("p1.host");
    const right = run(dragged, { verb: "move_by", id: "p1", direction: "right", mm: 200 }).doc;
    expect(right.services?.p1?.host).toMatchObject({ offset: 1700 });
    expect(messageOf(right, { verb: "move_by", id: "p1", direction: "down", mm: 200 })).toContain(
      "a lo largo",
    );
  });

  it("conserva su altura al pasar a otro muro, y en 3D sube y baja", () => {
    const doc = build([onWall("power", [], "p1")], kitchen());
    const other = run(doc, { verb: "move_to", id: "p1", at: pt(3900, 2000) }).doc;
    expect(other.services?.p1?.host).toMatchObject({ wall_id: "w2", z: 600 });
    const up = run(doc, { verb: "move_by", id: "p1", direction: "up", mm: 300 }, FRONT).doc;
    expect(up.services?.p1?.host).toMatchObject({ z: 900 });
    const set = run(doc, { verb: "resize", id: "p1", dimension: "height", mm: 1200 }).doc;
    expect(set.services?.p1?.host).toMatchObject({ z: 1200 });
  });

  it("mide, corre y gira una canaleta", () => {
    const { doc } = run(kitchen(), {
      verb: "add_service",
      service: "drain",
      at: pt(2000, 2000),
      channel: { run: "across", length: 1000, width: 200 },
    });
    const long = run(doc, { verb: "resize", id: "p1", dimension: "length", mm: 2000 }).doc;
    expect(long.services?.p1).toMatchObject({
      host: { at: pt(1000, 2000) },
      run: { to: pt(3000, 2000) },
    });
    const moved = run(doc, { verb: "move_to", id: "p1", at: pt(2000, 2500) }).doc;
    expect(moved.services?.p1?.run?.to).toEqual(pt(2500, 2500));
    const turned = run(doc, { verb: "rotate", id: "p1", by_deg: 90 }).doc;
    expect(turned.services?.p1?.run?.to).toEqual(pt(2000, 2500));
  });
});

describe("el dibujo", () => {
  it("dos puntos en el mismo lugar no se tapan", () => {
    const doc = build([onWall("water_cold", ["e1"]), onWall("water_hot", ["e1"])], kitchen());
    for (const { services = [] } of [planDrawing(doc), planSheet(doc).drawing]) {
      const [a, b] = services;
      if (!a || !b) throw new Error("faltan puntos");
      const apart = Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y);
      expect(apart).toBeGreaterThanOrEqual(a.radius + b.radius);
    }
  });
});

describe("ids", () => {
  it("un punto nuevo no toma el id de otra pieza", () => {
    const kitchen = installedKitchen();
    kitchen.openings.p7 = {
      id: "p7",
      wall_id: "w3",
      offset: 500,
      width: 900,
      type: "pass",
    } as (typeof kitchen.openings)[string];
    const done = resolveCommand(
      kitchen,
      { verb: "add_service", service: "gas", equipment_id: "e3" },
      { kind: "plan", rotation_deg: 0 },
    );
    expect(done.kind).toBe("ops");
    const next = done.kind === "ops" ? apply(kitchen, done.ops) : undefined;
    expect(next?.ok && Object.keys(next.value.services ?? {})).toContain("p8");
    expect(next?.ok && next.value.services).not.toHaveProperty("p7");
  });
});

describe("un solo dato: lo que lleva un muro son sus puntos", () => {
  const only = (doc: Doc) => Object.values(doc.services ?? {});
  const part = (id: string, changes: Extract<Command, { verb: "set_component" }>["changes"]) =>
    ({ verb: "set_component", id, changes }) as const;
  const tube = (x: object, z: object) =>
    ({
      kind: "tube",
      axis: "y",
      x: { at: "start", ...x },
      y: { at: "center" },
      z: { at: "start", ...z },
    }) as const;

  it("en un muro elegido va por la cara de adentro, sin altura inventada y como supuesto", () => {
    for (const wall_id of ["w1", "w2", "w3", "w4"]) {
      const { doc, said } = run(kitchen(), { verb: "add_service", service: "power", wall_id });
      const [point] = only(doc);
      if (point?.host.on !== "wall") throw new Error("no quedó en el muro");
      expect(point.host).toMatchObject({ wall_id });
      expect(point.host.z).toBeUndefined();
      const { at } = servicePlace(doc, point)!;
      expect(at.x > 0 && at.x < 4000 && at.y > 0 && at.y < 4000, wall_id).toBe(true);
      expect(doc.facts[`${point.id}.host`]?.sure).toBe("assumed");
      expect(said).toMatch(/supuesto/);
    }
  });

  it("dos seguidos no quedan encima, y ninguno en una puerta", () => {
    let doc = run(kitchen(), { verb: "add_service", service: "power", wall_id: "w3" }).doc;
    doc = run(doc, { verb: "add_service", service: "drain", wall_id: "w3" }).doc;
    const offsets = only(doc).map(({ host }) => (host.on === "wall" ? host.offset : -1));
    expect(new Set(offsets).size).toBe(2);
    const door = { op: "opening.add", id: "d", wall_id: "w2", type: "door" } as const;
    const made = apply(kitchen(), [{ ...door, offset: 1500, width: 1000 }]);
    if (!made.ok) throw new Error(made.error.message);
    const [point] = only(
      run(made.value, { verb: "add_service", service: "gas", wall_id: "w2" }).doc,
    );
    const { offset } = point!.host as { offset: number };
    expect(offset <= 1500 || offset >= 2500).toBe(true);
    expect(
      messageOf(made.value, { verb: "add_service", service: "gas", wall_id: "w2", along: 2000 }),
    ).toMatch(/puerta/);
    expect(
      messageOf(kitchen(), { verb: "add_service", service: "gas", wall_id: "w2", along: 9000 }),
    ).toMatch(/no hay muro/);
  });

  it("un desagüe pedido como parte queda como punto, y se saca igual", () => {
    const shape = tube({ gap: 600, size: 50 }, { gap: 400, size: 50 });
    const { doc } = run(kitchen(), part("w1", [{ part: "drain_1", shape }]));
    expect(doc.walls.w1?.component).toBeUndefined();
    expect(only(doc)).toMatchObject([
      { service: "drain", label: "desagüe de 50 mm", host: { offset: 600, z: 400 } },
    ]);
    const { doc: gone } = run(doc, part("w1", [{ part: "drain_1", reset: true }]));
    expect(only(gone)).toEqual([]);
    expect(messageOf(gone, part("w1", [{ part: "drain", hidden: true }]))).toMatch(
      /no tiene desagüe/,
    );
  });

  it("lo demás de la misma frase también se hace", () => {
    const { doc, said } = run(
      kitchen(),
      part("w1", [
        { part: "cladding", material: "acero_inoxidable" },
        { part: "vent_1", shape: tube({}, {}) },
      ]),
    );
    expect(doc.walls.w1?.component?.parts.cladding?.material).toBe("acero_inoxidable");
    expect(only(doc)).toMatchObject([{ service: "exhaust", label: "ventilación" }]);
    expect(said).toMatch(/ventilación/);
    expect(said).toMatch(/revestimiento/i);
  });

  it("en un equipo es el punto que lo sirve", () => {
    const [sink] = Object.values(kitchen().equipment).filter(({ label }) => /lava/i.test(label));
    const { doc } = run(kitchen(), part(sink!.id, [{ part: "drain_1", shape: tube({}, {}) }]));
    expect(doc.equipment[sink!.id]?.component).toBeUndefined();
    expect(only(doc)).toMatchObject([{ service: "drain", equipment_ids: [sink!.id] }]);
  });

  it("uno guardado como parte antes de esto sigue siendo esa parte", () => {
    const doc = structuredClone(kitchen());
    doc.walls.w1!.component = { parts: { drain_1: { shape: tube({ gap: 300, size: 50 }, {}) } } };
    const next = run(doc, part("w1", [{ part: "drain_1", reset: true }])).doc;
    expect(next.walls.w1?.component).toBeUndefined();
    expect(only(next)).toEqual([]);
  });

  const drains = (...offsets: number[]): Doc =>
    offsets.reduce(
      (doc, along) => run(doc, { verb: "add_service", service: "drain", wall_id: "w1", along }).doc,
      kitchen(),
    );
  const offsetsOf = (doc: Doc) => only(doc).map(({ host }) => (host as { offset: number }).offset);

  it("sacar varios saca los que se nombraron", () => {
    const doc = drains(500, 1500, 2500);
    const gone = run(doc, {
      ...part("w1", [
        { part: "drain_1", reset: true },
        { part: "drain_2", hidden: true },
      ]),
    });
    expect(offsetsOf(gone.doc)).toEqual([2500]);
    expect(only(run(doc, part("w1", [{ part: "drain", reset: true }])).doc)).toEqual([]);
  });

  it("el mismo nombre de parte corrige el punto que ya está, no agrega otro", () => {
    const doc = drains(500);
    const { doc: next, said } = run(
      doc,
      part("w1", [{ part: "drain_1", shape: tube({}, { gap: 600 }) }]),
    );
    expect(only(next)).toMatchObject([{ host: { offset: 500, z: 600 } }]);
    expect(said).toMatch(/60 cm/);
  });

  it("lo aproximado no queda como medida dicha", () => {
    const shape = tube({ gap: 300, size: 50 }, { gap: 400, size: 50 });
    const { doc } = run(kitchen(), part("w1", [{ part: "drain_1", shape, approx: "supuesto" }]));
    const [point] = only(doc);
    expect(point?.host).not.toHaveProperty("z");
    expect(point?.label).toBeUndefined();
    expect(doc.facts[`${point!.id}.host`]?.sure).toBe("assumed");
  });

  it("la izquierda es la de quien mira el muro desde adentro", () => {
    // w1 va de izquierda a derecha y w3 al revés: desde adentro, los dos parten por la izquierda.
    for (const id of ["w1", "w2", "w3", "w4"]) {
      const { doc } = run(kitchen(), part(id, [{ part: "vent_1", shape: tube({ gap: 700 }, {}) }]));
      const wall = doc.walls[id]!;
      const [point] = only(doc);
      const { at, normal } = servicePlace(doc, point!)!;
      // Mirando el muro desde adentro, la izquierda queda para este lado.
      const left = { x: -normal!.y, y: normal!.x };
      const reach = (p: { x: number; y: number }) => (p.x - at.x) * left.x + (p.y - at.y) * left.y;
      expect(Math.max(reach(wall.a), reach(wall.b)), id).toBeCloseTo(700, 0);
    }
  });

  it("una copia de un producto de marca trae también el desagüe", () => {
    const doc = structuredClone(kitchen());
    const [sink] = Object.values(doc.equipment).filter(({ label }) => /lava/i.test(label));
    sink!.catalog_id = "11111111-1111-4111-8111-111111111111";
    const changes = [
      { part: "drain_1", shape: tube({}, {}) },
      { part: "top", material: "granito" },
    ];
    const asked = resolveCommand(doc, part(sink!.id, changes), PLAN);
    if (asked.kind !== "question") throw new Error(asked.kind);
    const [copy] = asked.options;
    if (copy?.command.verb !== "raw") throw new Error("no es una copia");
    expect(copy.command.ops.map(({ op }) => op)).toContain("service.add");
    // Solo el punto no cambia el producto: se pone sin preguntar.
    expect(only(run(doc, part(sink!.id, changes.slice(0, 1))).doc)).toHaveLength(1);
  });

  it("lo que no cabe se dice con su motivo", () => {
    const add = { verb: "add_service", service: "drain", wall_id: "w1" } as const;
    const low = apply(kitchen(), [{ op: "wall.set", id: "w1", patch: { height: 2000 } }]);
    if (!low.ok) throw new Error(low.error.message);
    expect(messageOf(low.value, { ...add, z: 2500 })).toMatch(/2,00 m de alto/);
    expect(messageOf(kitchen(), { ...add, channel: {} })).toMatch(/canaleta va en el piso/);
    const door = { op: "opening.add", id: "d", wall_id: "w2", type: "door" } as const;
    const made = apply(kitchen(), [{ ...door, offset: 1500, width: 1000 }]);
    if (!made.ok) throw new Error(made.error.message);
    expect(messageOf(made.value, part("d", [{ part: "drain_1", shape: tube({}, {}) }]))).toMatch(
      /Toque el muro/,
    );
  });
});
