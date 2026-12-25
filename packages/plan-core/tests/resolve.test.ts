import { isFurnitureName } from "../src/furniture.ts";
import type { Command, Resolved, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, type Doc, pieceCenter, resolveCommand } from "../src/index.ts";
import { build, corridorDoc, fixture, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
const simple = (): Doc => fixture("cocina-simple");
const ele = (): Doc => fixture("cocina-en-l");
const dome = (): Doc => fixture("comedor-boveda");

/** Cámara dentro de la cocina, a la altura de los ojos. `steep`: casi desde el techo. */
const camera = (from: [number, number], to: [number, number], steep = false): View => ({
  kind: "scene",
  camera: {
    position: { x: from[0], y: from[1], z: steep ? 9000 : 1600 },
    target: { x: to[0], y: to[1], z: steep ? 0 : 1200 },
    fov_deg: 60,
  },
});

/** Resuelve y aplica; falla si no salieron operaciones. */
function run(doc: Doc, command: Command, view = PLAN): { doc: Doc; said: string; count: number } {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.value, said: resolved.said, count: resolved.ops.length };
}
function errorOf(doc: Doc, command: Command, view = PLAN): string {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "error") throw new Error(JSON.stringify(resolved));
  return resolved.message;
}
function questionOf(
  doc: Doc,
  command: Command,
  view = PLAN,
): Extract<Resolved, { kind: "question" }> {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "question") throw new Error(JSON.stringify(resolved));
  return resolved;
}

describe("move_by", () => {
  it("corre un equipo y lo dice con la medida real", () => {
    const { doc, said } = run(simple(), { verb: "move_by", id: "e1", direction: "right", mm: 500 });
    expect(doc.equipment.e1?.position).toEqual(pt(3000, 350));
    expect(said).toBe("Corrí el lavaplatos 50 cm a la derecha.");
  });

  it("los ejes no están en espejo: arriba es y menor, en un plano asimétrico", () => {
    expect(
      run(ele(), { verb: "move_by", id: "k1", direction: "up", mm: 500 }).doc.elements.k1?.path,
    ).toEqual([pt(2200, 2900)]);
    expect(
      run(ele(), { verb: "move_by", id: "s1", direction: "down", mm: 100 }).doc.soffits.s1?.polygon,
    ).toEqual([pt(0, 100), pt(900, 100), pt(0, 1000)]);
  });

  it("si choca antes, ofrece correrla hasta donde cabe", () => {
    const { text, options } = questionOf(simple(), {
      verb: "move_by",
      id: "e1",
      direction: "left",
      mm: 2500,
    });
    expect(text).toContain("el lavaplatos chocaría con un muro");
    expect(options).toEqual([
      {
        label: "Sí, 1,80 m a la izquierda",
        command: { verb: "move_by", id: "e1", direction: "left", mm: 1800 },
      },
    ]);
  });

  it("no deja una pieza al otro lado de los muros de afuera", () => {
    const { text } = questionOf(simple(), {
      verb: "move_by",
      id: "e2",
      direction: "left",
      mm: 9000,
    });
    expect(text).toContain("quedaría fuera de los muros");
  });

  it("un muro corre de lado, los que llegan se estiran y los vanos no se mueven del lugar", () => {
    const { doc } = run(ele(), { verb: "move_by", id: "w6", direction: "left", mm: 300 });
    expect(doc.walls.w6).toMatchObject({ a: pt(-375, -75), b: pt(-375, 4575) });
    expect(doc.walls.w1).toMatchObject({ a: pt(-375, -75), b: pt(6075, -75) });
    expect(doc.walls.w8).toMatchObject({ a: pt(-375, 2500), b: pt(1500, 2500) });
    // La ventana partía en x = 725 y ahí sigue.
    expect((doc.walls.w1?.a.x ?? 0) + (doc.openings.v1?.offset ?? 0)).toBe(725);
  });

  it("un muro unido no corre a lo largo: pregunta hacia qué lado", () => {
    const { options } = questionOf(simple(), {
      verb: "move_by",
      id: "w4",
      direction: "up",
      mm: 300,
    });
    expect(options.map((item) => item.label).sort()).toEqual([
      "30 cm a la derecha",
      "30 cm a la izquierda",
    ]);
  });

  it("un vano corre por su muro, se detiene en el tope y lo dice", () => {
    const { doc, said } = run(simple(), {
      verb: "move_by",
      id: "p1",
      direction: "left",
      mm: 3000,
    });
    expect(doc.openings.p1?.offset).toBe(75);
    expect(said).toBe("Corrí la puerta 50 cm a la izquierda, hasta el tope: los 3,00 m no cabían.");
  });

  it("un vano se detiene antes del vano vecino", () => {
    const doc = build(
      [{ op: "opening.add", id: "o2", wall_id: "w1", offset: 2000, width: 800, type: "window" }],
      corridorDoc(),
    );
    const moved = run(doc, { verb: "move_by", id: "o1", direction: "right", mm: 2500 });
    expect(moved.doc.openings.o1?.offset).toBe(1100);
  });
});

describe("move_by mirando el 3D", () => {
  it("la derecha depende de dónde está parada la persona", () => {
    const command: Command = { verb: "move_by", id: "e1", direction: "right", mm: 200 };
    const facing = run(simple(), command, camera([2500, 3500], [2300, 0]));
    expect(facing.doc.equipment.e1?.position).toEqual(pt(2700, 350));
    const behind = run(simple(), command, camera([2500, 200], [2700, 3900]));
    expect(behind.doc.equipment.e1?.position).toEqual(pt(2300, 350));
  });

  it("de frente, arriba es hacia el cielo; desde el techo, hacia el fondo", () => {
    const command: Command = { verb: "move_by", id: "s1", direction: "up", mm: 100 };
    const lifted = run(ele(), command, camera([1700, 4000], [1700, 0]));
    expect(lifted.doc.soffits.s1).toMatchObject({ drop: 200, polygon: ele().soffits.s1?.polygon });
    const pushed = run(
      ele(),
      { ...command, direction: "down" },
      camera([1700, 2500], [1700, 2000], true),
    );
    expect(pushed.doc.soffits.s1?.polygon[0]).toEqual(pt(0, 100));
  });

  it("lo que está apoyado en el piso nunca se despega de él, se mire como se mire", () => {
    const away: Command = { verb: "move_by", id: "e1", direction: "down", mm: 200 };
    for (const steep of [false, true]) {
      for (const base_z of [undefined, 0]) {
        const doc = simple();
        delete doc.equipment.e1!.base_z;
        if (base_z !== undefined) doc.equipment.e1!.base_z = base_z;
        const moved = run(doc, away, camera([2500, 3500], [2500, 100], steep));
        expect(moved.doc.equipment.e1?.position).toEqual(pt(2500, 550));
        expect(moved.doc.equipment.e1?.base_z).toBe(base_z);
        expect(moved.said).toBe("Corrí el lavaplatos 20 cm hacia usted.");
      }
    }
  });

  it("lo colgado sí sube, y un muro corre de lado en vez de reclamar", () => {
    const front = camera([2500, 3500], [2500, 100]);
    const hung = simple();
    hung.equipment.e1 = { ...hung.equipment.e1!, base_z: 1400 };
    const up: Command = { verb: "move_by", id: "e1", direction: "up", mm: 100 };
    expect(run(hung, up, front).doc.equipment.e1).toMatchObject({
      base_z: 1500,
      position: hung.equipment.e1.position,
    });
    const wall = run(simple(), { ...up, id: "w1" }, front);
    expect(wall.said).toBe("Corrí el muro 10 cm hacia el fondo.");
  });
});

describe("snap_to", () => {
  it("la espalda queda contra la cara interior, no contra el eje, y el frente hacia adentro", () => {
    const { doc, said } = run(simple(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "wall", wall_id: "w4" },
    });
    // Cara interior en x = 0; el eje está en -75.
    expect(doc.equipment.e1).toMatchObject({ position: { x: 350 }, rotation: -90 });
    expect(doc.equipment.e1?.attach).toEqual({ to: { kind: "wall", wall_id: "w4" }, gap: 0 });
    expect(said).toBe("Dejé el lavaplatos tocando el muro de la izquierda.");
  });

  it("en una esquina toca las dos caras, con la separación pedida", () => {
    const { doc } = run(simple(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "corner", where: "bottom_right" },
      gap: 50,
    });
    expect(doc.equipment.e1?.position).toEqual(pt(4600, 3250));
  });

  it("elige las esquinas del recinto donde está la pieza, y respeta los muros nombrados", () => {
    const where = run(ele(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "corner", where: "bottom_right" },
    });
    expect(where.doc.equipment.e1?.position).toEqual(pt(5600, 2000));
    const named = run(ele(), {
      verb: "snap_to",
      id: "s1",
      target: { kind: "corner", wall_a: "w5", wall_b: "w4" },
      how: "diagonal",
    });
    expect(named.doc.soffits.s1?.polygon).toEqual([pt(3500, 4500), pt(3500, 3600), pt(2600, 4500)]);
  });

  it("en 3D, 'esta esquina' es la que se tocó", () => {
    const view = camera([2500, 3500], [2300, 0]);
    if (view.kind !== "scene") throw new Error("cámara");
    const hit = { entity_id: "w2", point: { x: 4990, y: 300, z: 1000 } };
    const { doc } = run(
      simple(),
      { verb: "snap_to", id: "e1", target: { kind: "corner" } },
      { ...view, hit },
    );
    expect(doc.equipment.e1?.position.x).toBeGreaterThan(4000);
    expect(doc.equipment.e1?.position.y).toBeLessThan(1000);
  });

  it("si dos esquinas están igual de cerca, pregunta", () => {
    const { options } = questionOf(simple(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "corner" },
    });
    expect(options).toHaveLength(2);
    for (const option of options) run(simple(), option.command);
  });

  it("con un ángulo pregunta cómo; solo a una cenefa le ofrece cortar el canto", () => {
    const target = { kind: "corner", where: "bottom_right" } as const;
    const soffit = questionOf(ele(), { verb: "snap_to", id: "s1", target, angle: 45 });
    expect(soffit.options.map((item) => item.command)).toEqual([
      { verb: "snap_to", id: "s1", target, angle: 45, how: "rotated" },
      { verb: "snap_to", id: "s1", target, angle: 45, how: "diagonal" },
      { verb: "set_edge", id: "s1", edge: "chamfer" },
    ]);
    const sink = questionOf(simple(), { verb: "snap_to", id: "e1", target, angle: 45 });
    expect(sink.options).toHaveLength(2);
  });

  it("un equipo en diagonal mira hacia el recinto y toca los muros con las esquinas de su espalda", () => {
    const { doc } = run(simple(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "corner", where: "top_left" },
      how: "diagonal",
    });
    const { x, y } = doc.equipment.e1?.position ?? pt(0, 0);
    // Espalda de 1400 y fondo de 700: 700 + 350 desde la esquina, por la bisectriz.
    expect(Math.hypot(x, y)).toBeCloseTo(1050, 6);
    expect(x).toBeCloseTo(y, 6);
    expect(doc.equipment.e1?.rotation).toBe(-45);
  });

  it("una cenefa en diagonal es un triángulo de la misma área", () => {
    const doc = build(
      [
        {
          op: "soffit.add",
          id: "sx",
          polygon: [pt(1000, 1500), pt(2600, 1500), pt(2600, 2000), pt(1000, 2000)],
          drop: 300,
        },
      ],
      simple(),
    );
    const { doc: after } = run(doc, {
      verb: "snap_to",
      id: "sx",
      target: { kind: "corner", where: "bottom_left" },
      how: "diagonal",
    });
    // 1600 × 500 = 0,8 m²: catetos de 1264,9 mm, redondeados al centímetro.
    expect(after.soffits.sx?.polygon).toHaveLength(3);
    expect(after.soffits.sx?.polygon).toEqual(
      expect.arrayContaining([pt(0, 4000), pt(0, 2740), pt(1260, 4000)]),
    );
  });

  it("pegado a un vano: contra su muro y al centro del vano", () => {
    const { doc } = run(simple(), {
      verb: "snap_to",
      id: "e1",
      target: { kind: "piece", id: "p1" },
      gap: 20,
    });
    // La puerta va de x = 500 a 1400: al centro, el lavaplatos quedaría desde 250.
    expect(doc.equipment.e1).toMatchObject({ position: pt(950, 3630), rotation: 180 });
  });

  it("una campana queda sobre su equipo; la separación es la altura libre", () => {
    const { doc } = run(simple(), {
      verb: "snap_to",
      id: "e3",
      target: { kind: "piece", id: "e2" },
      gap: 800,
    });
    expect(doc.equipment.e3?.base_z).toBe(1700);
  });
});

describe("snap_to a un punto: es el CENTRO que se quiere, nunca una esquina", () => {
  it("vale igual para equipos, cenefas y elementos, y no los gira", () => {
    const at = pt(1700, 1300);
    for (const id of ["e1", "s1", "k1"]) {
      const start = build(
        [{ op: "equipment.set", id: "e1", patch: { footprint: { w: 800, d: 600 } } }],
        ele(),
      );
      const { doc } = run(start, { verb: "snap_to", id, target: { kind: "point", at } });
      const center = pieceCenter(doc, id);
      expect(center?.x).toBeCloseTo(at.x, 6);
      expect(center?.y).toBeCloseTo(at.y, 6);
      expect(doc.equipment.e1?.rotation).toBe(start.equipment.e1?.rotation);
    }
  });

  it("un vano se proyecta sobre su muro: su centro queda frente al punto", () => {
    const { doc } = run(simple(), {
      verb: "snap_to",
      id: "v1",
      target: { kind: "point", at: pt(1500, 900) },
    });
    expect(doc.openings.v1).toMatchObject({ wall_id: "w1", offset: 825 });
    expect(pieceCenter(doc, "v1")).toEqual(pt(1500, -75));
  });
});

describe("rotate, align y resize", () => {
  it("al girar sigue tocando su muro", () => {
    const { doc } = run(simple(), { verb: "rotate", id: "e1", by_deg: 90 });
    expect(doc.equipment.e1).toMatchObject({ position: pt(2500, 700), rotation: 90 });
  });

  it("lo que está contra un muro se alinea corriendo a lo largo de él", () => {
    const { doc, said } = run(simple(), { verb: "align", id: "e1", with_id: "p1" });
    expect(doc.equipment.e1?.position).toEqual(pt(950, 350));
    expect(said).toContain("1,55 m a la izquierda");
  });

  it("si da lo mismo por qué eje alinear, pregunta y cada opción resuelve", () => {
    const { options } = questionOf(ele(), { verb: "align", id: "k1", with_id: "e1" });
    const paths = options.map((option) => run(ele(), option.command).doc.elements.k1?.path[0]);
    expect(paths).toEqual([pt(4700, 3400), pt(2200, 400)]);
  });

  it("al cambiar el fondo conserva el muro que toca; keep manda", () => {
    const deeper: Command = { verb: "resize", id: "e1", dimension: "depth", mm: 900 };
    expect(run(simple(), deeper).doc.equipment.e1?.position).toEqual(pt(2500, 450));
    const wider: Command = { verb: "resize", id: "e1", dimension: "width", mm: 1800, keep: "left" };
    expect(run(simple(), wider).doc.equipment.e1?.position).toEqual(pt(2700, 350));
  });

  it("achicar un equipo no arrastra la campana que tiene encima", () => {
    const { doc } = run(simple(), { verb: "resize", id: "e2", dimension: "depth", mm: 700 });
    expect(doc.equipment.e2?.position).toEqual(pt(4650, 1400));
    expect(doc.equipment.e3).toEqual(simple().equipment.e3);
  });

  it("un muro con una punta libre mueve esa punta; unido por las dos, pregunta cuál", () => {
    const free = run(ele(), { verb: "resize", id: "w8", dimension: "length", mm: 1000 });
    expect(free.doc.walls.w8?.b).toEqual(pt(1000, 2500));
    const { options } = questionOf(simple(), {
      verb: "resize",
      id: "w1",
      dimension: "length",
      mm: 6000,
    });
    expect(options).toHaveLength(2);
    const right = options.find((option) => option.label.includes("derecha"));
    const { doc } = run(simple(), right?.command as Command);
    expect(doc.walls.w2?.a.x).toBe(6075);
    expect(doc.walls.w1).toMatchObject({ a: pt(-75, -75), b: pt(6075, -75) });
  });

  it("donde llegan varios muros a la punta, corre el que da la medida por dentro", () => {
    const { doc } = run(ele(), {
      verb: "resize",
      id: "w3",
      dimension: "length",
      mm: 3000,
      keep: "right",
    });
    // La bodega queda de 3,00 m entre la cara del tabique nuevo (100 mm) y el muro derecho.
    expect(doc.walls.w7?.a.x).toBe(2950);
    expect(doc.walls.w4).toEqual(ele().walls.w4);
  });
});

describe("delete, set_state y las demás", () => {
  it("borra con las cotas que lo medían y lo avisa", () => {
    const doc = build(
      [
        {
          op: "dim.add",
          from: { kind: "wall_end", wall_id: "w1", end: "a" },
          to: { kind: "opening_edge", opening_id: "v1", edge: "start" },
        },
      ],
      simple(),
    );
    const { doc: after, said } = run(doc, { verb: "delete", id: "w1" });
    expect(said).toBe("Borré el muro, con la ventana y la cota que lo medía.");
    expect(after.walls.w1).toBeUndefined();
    expect(after.dimensions).toEqual({});
  });

  it("marca el estado de muros, equipos y vanos", () => {
    const state = "demolish";
    expect(run(simple(), { verb: "set_state", id: "w1", state }).doc.walls.w1?.kind).toBe(state);
    expect(run(simple(), { verb: "set_state", id: "e1", state }).doc.equipment.e1?.state).toBe(
      state,
    );
    expect(run(simple(), { verb: "set_state", id: "v1", state }).doc.openings.v1?.state).toBe(
      state,
    );
  });

  it("reparte a lo largo de un muro con la misma luz libre en las puntas", () => {
    const doc = build(
      [
        {
          op: "equipment.place",
          id: "e9",
          label: "mesón",
          footprint: { w: 600, d: 700 },
          position: pt(4000, 350),
          rotation: 0,
        },
      ],
      build(
        [
          { op: "equipment.remove", id: "e3" },
          { op: "equipment.remove", id: "e2" },
        ],
        simple(),
      ),
    );
    const { doc: after } = run(doc, { verb: "distribute", ids: ["e9", "e1"], along: "w1" });
    // 5000 − 1400 − 600 = 3000, en tres partes de 1000.
    expect(after.equipment.e1?.position).toEqual(pt(1700, 350));
    expect(after.equipment.e9?.position).toEqual(pt(3700, 350));
  });

  it("inclina el cielo de cara a cara del recinto, y sin recinto cambia todo el plano", () => {
    const sloped = run(ele(), {
      verb: "set_ceiling",
      space_id: "r1",
      h: 2400,
      to: { h: 3000, direction: "up" },
    });
    expect(sloped.doc.ceilings.c1?.shape).toMatchObject({
      dir_deg: 270,
      points: [
        { u: 0, h: 2400 },
        { u: 4500, h: 3000 },
      ],
    });
    const flat = run(dome(), { verb: "set_ceiling", h: 2500 });
    expect(flat.doc.level.ceiling_h).toBe(2500);
    expect(flat.doc.ceilings.c1?.shape).toEqual({ kind: "flat", h: 2500 });
  });

  it("a product of the library comes with its own materials", () => {
    const worn: Doc = {
      ...simple(),
      finishes: {
        e1: { material: "cobre" },
        "e1/top": { material: "laton" },
        "*:floor": { material: "gres" },
      },
    };
    const { doc } = run(worn, { verb: "replace", id: "e1", label: "Horno", catalog_id: "p1" });
    expect(doc.finishes).toEqual({ "*:floor": { material: "gres" } });
    const drawn = run(worn, { verb: "replace", id: "e1", label: "Horno" });
    expect(drawn.doc.finishes).toEqual(worn.finishes);
  });

  it("cambia un equipo por otro en el mismo lugar, sin heredar su ficha ni su categoría", () => {
    const { doc } = run(simple(), { verb: "replace", id: "e1", label: "lavafondos" });
    expect(doc.equipment.e1).toMatchObject({ label: "lavafondos", position: pt(2500, 350) });
    expect(doc.equipment.e1).not.toHaveProperty("category");
  });

  it("lo que parecía una silla y es un lavamanos vuelve a ser equipo", () => {
    const doc = simple();
    (doc.equipment.e1 as { group?: string }).group = "furniture";
    doc.facts["e1.label"] = { source: "import", sure: "assumed" };
    const sink = run(doc, { verb: "replace", id: "e1", label: "Lavamanos" }).doc;
    expect(sink.equipment.e1).not.toHaveProperty("group");
    expect(sink.facts).not.toHaveProperty(["e1.label"]);
    const bought = run(doc, { verb: "replace", id: "e1", label: "Mesa", catalog_id: "p1" }).doc;
    expect(bought.equipment.e1).not.toHaveProperty("group");
    const stool = run(doc, { verb: "replace", id: "e1", label: "Piso alto" }).doc;
    expect(stool.equipment.e1?.group).toBe("furniture");
    // El nombre solo no confirma que sea un mueble.
    expect(stool.facts["e1.label"]?.sure).toBe("assumed");
  });

  it("reconoce un nombre de mueble, y no confunde un mesón con una mesa", () => {
    const furniture = [
      ...[
        "Silla",
        "Sillas de escritorio",
        "Silla alta",
        "Mesa",
        "Mesas comedor",
        "Mesa de comedor",
      ],
      ...["Mesa redonda", "Mesa para 4 personas", "Mesa 2", "Árbol", "Árboles", "Planta", "Bancas"],
    ];
    const equipment = [
      ...[
        "Mesa de trabajo",
        "Mesa fría",
        "Mesas frías",
        "Mesa con lavafondos",
        "Mesa de prelavado",
      ],
      ...["Mesa fregadero", "Mesa mural", "Mesa con repisa", "Mesa con respaldo", "Mesa central"],
      ...[
        "Mesa de corte",
        "Mesa bain marie",
        "Mesa pastelera",
        "Mesa autoservicio",
        "Mesa neutra",
        "Mesa rectangular",
      ],
      ...["Planta de tratamiento", "Banco de hielo", "Mesón", "Lavamanos", "Equipo", "Repisa", ""],
    ];
    expect(furniture.filter((name) => !isFurnitureName(name))).toEqual([]);
    expect(equipment.filter(isFurnitureName)).toEqual([]);
  });

  it("raw pasa por la misma revisión", () => {
    const bad: Command = {
      verb: "raw",
      ops: [{ op: "equipment.move", id: "e1", position: pt(4400, 1400) }],
    };
    expect(errorOf(simple(), bad)).toContain("chocaría");
  });
});

describe("lo que no se puede", () => {
  it("lo que ya no existe da error, y lo que ya está así no cambia nada", () => {
    expect(errorOf(simple(), { verb: "delete", id: "nada" })).toBe("Eso ya no está en el plano.");
    const again = run(simple(), { verb: "align", id: "e1", with_id: "v1" });
    expect(again).toMatchObject({ count: 0, said: "Ya está así: no cambié nada." });
  });

  it("en 3D, mirando casi en diagonal, ofrece el otro eje si el más parecido no cabe", () => {
    // El lavaplatos está contra el muro de atrás; la cámara lo mira a 31° desde la derecha.
    const angle = (31 * Math.PI) / 180;
    const from: [number, number] = [2500 + 4000 * Math.cos(angle), 350 + 4000 * Math.sin(angle)];
    const order: Command = { verb: "move_by", id: "e1", direction: "right", mm: 500 };
    const resolved = resolveCommand(simple(), order, camera(from, [2500, 350]));
    if (resolved.kind !== "question") throw new Error(JSON.stringify(resolved));
    expect(resolved.text).toBe(
      "No se puede: el lavaplatos chocaría con un muro. ¿Lo muevo para el otro lado?",
    );
    expect(resolved.options.map((item) => item.label)).toEqual(["Sí, 50 cm hacia usted"]);
    const { doc } = run(simple(), resolved.options[0]!.command, camera(from, [2500, 350]));
    expect(doc.equipment.e1?.position).toEqual(pt(3000, 350));
    // De frente no hay duda: ahí solo se dice que no.
    const front = resolveCommand(simple(), order, camera([6500, 350], [2500, 350]));
    expect(front.kind).toBe("error");
  });

  it("los mensajes no muestran ids", () => {
    const message = errorOf(simple(), { verb: "move_by", id: "e1", direction: "up", mm: 50 });
    expect(message).toBe("No se puede: el lavaplatos chocaría con un muro.");
  });
});
