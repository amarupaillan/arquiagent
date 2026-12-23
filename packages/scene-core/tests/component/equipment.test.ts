import { EQUIPMENT_KINDS, equipmentSolids } from "../../src/equipment.ts";
import { Surface } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import { emptyScene } from "../../src/scene.ts";
import { resolveFinish } from "../../src/finishes.ts";
import { lookMaterial, materialOf } from "../../src/materials.ts";
import { drawEquipment } from "../../src/equipment.ts";
import { equipment, LABELS } from "../equipment/helpers.ts";
import { boxOf, changed, expectApart, expectSound, partsOf, piecesOf, sizeOf } from "./helpers.ts";

const RACK = { footprint: { w: 1200, d: 500 }, height: 1800 };
const names = (eq: ReturnType<typeof equipment>): string[] => [
  ...new Set(equipmentSolids(eq).solids.map((s) => s.part ?? "")),
];
const count = (eq: ReturnType<typeof equipment>, group: string): number =>
  names(eq).filter((n) => new RegExp(`^${group}(_\\d+)?$`).test(n)).length;

describe("a sheet made in another way", () => {
  const sheet = changed("estantería", {}, RACK);

  it("a wire shelf takes the same space and has its rods where they were asked", () => {
    const grid = changed("estantería", { shelf_2: { surface: { kind: "grid", pitch: 40 } } }, RACK);
    const [was, is] = [sizeOf(sheet, "shelf_2"), sizeOf(grid, "shelf_2")];
    for (const k of ["x", "y", "z", "low"] as const) expect(is[k]).toBeCloseTo(was[k], 6);
    const [solid, ...rest] = partsOf(grid, "shelf_2");
    expect(rest).toHaveLength(0);
    expect(solid?.id).toBe("e1/shelf_2");
    const rods = piecesOf(grid, solid!).filter((b) => b.x[1] - b.x[0] < 4.001);
    const middles = rods.map((b) => (b.x[0] + b.x[1]) / 2).sort((a, b) => a - b);
    expect(middles.length).toBeGreaterThan(20);
    middles.slice(1).forEach((x, i) => expect(x - middles[i]!).toBeCloseTo(40, 6));
    expectSound([solid!]);
    expectApart(grid, solid!);
    expect(names(grid)).toEqual(names(sheet));
  });

  it.each(Surface.shape.kind.options)("%s: same space, closed and without overlaps", (kind) => {
    for (const label of ["estantería", "refrigerador 2 puertas", "mesón con respaldo"]) {
      const part = { estantería: "shelf_1", "mesón con respaldo": "splashback" }[label] ?? "door_1";
      const one = part === "splashback" ? { count: 1 } : {};
      const eq = changed(label, { [part]: { ...one, surface: { kind } } }, RACK);
      const plain = changed(label, part === "splashback" ? { splashback: { count: 1 } } : {}, RACK);
      const [was, is] = [sizeOf(plain, part), sizeOf(eq, part)];
      for (const k of ["x", "y", "z", "low"] as const) {
        expect(Math.abs(is[k] - was[k]), `${label} ${k}`).toBeLessThan(1);
      }
      expectSound(partsOf(eq, part));
      for (const solid of partsOf(eq, part)) expectApart(eq, solid);
    }
  });

  it("a perforated sheet has real holes at their distance", () => {
    const eq = changed(
      "estantería",
      { shelf_1: { surface: { kind: "perforated", pitch: 50, bar: 20 } } },
      RACK,
    );
    const [solid] = partsOf(eq, "shelf_1");
    const pieces = piecesOf(eq, solid!);
    const filled = (x: number, y: number): boolean =>
      pieces.some((b) => x > b.x[0] && x < b.x[1] && y > b.y[0] && y < b.y[1]);
    const { x } = boxOf(eq, [solid!]);
    const along = Array.from({ length: 4000 }, (_, i) => x[0] + ((i + 0.5) * (x[1] - x[0])) / 4000);
    const row = [0, 5, 10, 15, 20, 25].map((y) => along.map((at) => filled(at, y)));
    const holes = Math.max(...row.map((r) => r.filter((f, i) => !f && r[i - 1]).length));
    expect(holes).toBeGreaterThan(18);
    expect(sizeOf(eq, "shelf_1").x).toBeCloseTo(sizeOf(sheet, "shelf_1").x);
  });

  it("opens the grid when there would be too many rods, and says so", () => {
    const eq = changed(
      "estantería",
      { shelf_1: { surface: { kind: "grid", pitch: 5, bar: 2 } } },
      { footprint: { w: 1600, d: 600 }, height: 1800 },
    );
    expect(piecesOf(eq, partsOf(eq, "shelf_1")[0]!).length).toBeLessThanOrEqual(300);
    expect(drawEquipment(eq).made.notes).toEqual([
      "La rejilla se dibuja con una varilla cada 10 mm para que la maqueta no se ponga lenta.",
    ]);
  });
});

describe("how many there are", () => {
  it("a rack of three levels becomes one of four, evenly spaced", () => {
    const low = { footprint: { w: 1200, d: 500 }, height: 1300 };
    expect(count(changed("estantería", {}, low), "shelf")).toBe(3);
    const four = changed("estantería", { shelf: { count: 4 } }, low);
    const z = [1, 2, 3, 4].map((n) => sizeOf(four, `shelf_${n}`).low);
    expect(count(four, "shelf")).toBe(4);
    expect(z[2]! - z[1]!).toBeCloseTo(z[1]! - z[0]!);
    expect(z[3]! - z[2]!).toBeCloseTo(z[1]! - z[0]!);
  });

  it("a long rack has one part per level, with a solid per bay", () => {
    const eq = equipment("estantería", { footprint: { w: 3000, d: 500 }, height: 1300 });
    const { solids } = equipmentSolids(eq);
    expect(solids.filter((s) => s.part === "shelf_2").map((s) => s.id)).toEqual([
      "e1/shelf_2",
      "e1/shelf_2_b2",
    ]);
    expect(count(eq, "shelf")).toBe(3);
    const grid = changed("estantería", { shelf_2: { surface: { kind: "grid" } } }, eq);
    expect(partsOf(grid, "shelf_2").map((s) => s.shape.kind)).toEqual(["group", "group"]);
  });

  it("wire below, sheet in the middle and hooks above", () => {
    const eq = changed(
      "estantería",
      {
        shelf: { count: 4 },
        shelf_1: { surface: { kind: "grid", pitch: 25, bar: 4 } },
        shelf_4: { surface: { kind: "hooks" }, z: 1700 },
      },
      RACK,
    );
    const kinds = [1, 2, 3, 4].map((n) => partsOf(eq, `shelf_${n}`)[0]?.shape.kind);
    expect(kinds).toEqual(["group", "prism", "prism", "group"]);
    expect(sizeOf(eq, "shelf_4").low).toBeCloseTo(1700);
    const hooks = piecesOf(eq, partsOf(eq, "shelf_4")[0]!);
    expect(hooks.every((b) => b.x[1] - b.x[0] < 40)).toBe(true);
    expectSound(equipmentSolids(eq).solids);
  });

  it("a worktop with a splashback and two lower shelves", () => {
    const eq = changed("mesón", {
      splashback: { count: 1, size: { h: 300 }, material: "cobre" },
      shelf: { count: 2 },
    });
    expect(count(eq, "shelf")).toBe(2);
    const back = sizeOf(eq, "splashback");
    expect([back.low, back.z]).toEqual([900, 300]);
    expect(boxOf(eq, partsOf(eq, "splashback")).y[0]).toBeCloseTo(-400);
    expect(sizeOf(eq, "shelf_2").low).toBeGreaterThan(sizeOf(eq, "shelf_1").low + 200);
    expect(sizeOf(eq, "shelf_2").low).toBeLessThan(700);
    expect(count(changed("mesón", { shelf: { count: 0 } }), "shelf")).toBe(0);
  });

  it("a sink goes from one bowl to two, and each part has its material", () => {
    const one = changed("lavafondos 1 taza", { bowl_1: { material: "cobre" } });
    expect(count(one, "bowl")).toBe(1);
    const two = changed("lavafondos 1 taza", {
      bowl: { count: 2, material: "acero_inoxidable" },
      bowl_1: { material: "cobre" },
    });
    expect(count(two, "bowl")).toBe(2);
    expect(count(two, "faucet")).toBe(2);
    expect(new Set(partsOf(two, "bowl_1").map((s) => s.material))).toEqual(new Set(["cobre"]));
    expect(partsOf(two, "bowl_2")[0]?.material).toBe("acero_inoxidable");
    expect(partsOf(two, "top")[0]?.material).toBeUndefined();
    expect(boxOf(two, partsOf(two, "bowl_1")).x[0]).toBeLessThan(
      boxOf(two, partsOf(two, "bowl_2")).x[0],
    );
    expectSound(equipmentSolids(two).solids);
  });

  it.each(EQUIPMENT_KINDS)("%s: any group, from none to many", (kind) => {
    const usual = changed(LABELS[kind], {}, { footprint: { w: 1200, d: 800 } });
    const groups = new Set(names(usual).map((n) => n.replace(/_\d+$/, "")));
    for (const group of groups) {
      for (const n of [0, 1, 3, 12]) {
        const eq = changed(LABELS[kind], { [group]: { count: n } });
        const { solids } = equipmentSolids(eq);
        const ids = solids.map((s) => s.id);
        expect(new Set(ids).size, `${group} ${n}`).toBe(ids.length);
        if (kind !== "wall_shelf" || !["lip", "rail", "bracket"].includes(group)) {
          expect(count(eq, group), `${group} ${n}`).toBe(n);
        }
        for (const s of solids) expect(JSON.stringify(s.shape), s.id).not.toContain("null");
      }
    }
  });
});

describe("changes of one part", () => {
  it("a taller hood filter in bars follows the length of the hood", () => {
    const surface = { kind: "bars", pitch: 40 } as const;
    const hood = (w: number) =>
      changed("campana mural", { filter: { surface } }, { footprint: { w, d: 1000 }, height: 500 });
    const [short, long] = [hood(1500), hood(3000)];
    expect(count(long, "filter")).toBeGreaterThan(count(short, "filter"));
    const plain = changed("campana mural", {}, { footprint: { w: 3000, d: 1000 }, height: 500 });
    for (const k of ["x", "y", "z", "low"] as const) {
      expect(sizeOf(long, "filter_1")[k]).toBeCloseTo(sizeOf(plain, "filter_1")[k], 6);
    }
    expect(partsOf(long, "filter_2")[0]?.shape.kind).toBe("group");
    expectSound(partsOf(long, "filter_1"));
  });

  it("the door carries its handle; hidden, both go away", () => {
    const eq = changed("refrigerador 1 puerta", { door_1: { shift: { x: 50 } } });
    const was = changed("refrigerador 1 puerta", {});
    const x = (e: typeof eq, part: string): number => boxOf(e, partsOf(e, part)).x[0];
    expect(x(eq, "handle_1")).toBeCloseTo(x(was, "handle_1") + 50);
    const gone = names(changed("refrigerador 1 puerta", { door_1: { hidden: true } }));
    expect(gone).not.toContain("door_1");
    expect(gone).not.toContain("handle_1");
    const kept = changed("refrigerador 1 puerta", {
      door_1: { hidden: true },
      handle_1: { hidden: false },
    });
    expect(names(kept)).toContain("handle_1");
  });

  it("a refrigerator door in another surface keeps its handle and loses its glass", () => {
    const eq = changed("refrigerador 2 puertas vidrio", { door_1: { surface: { kind: "grid" } } });
    expect(partsOf(eq, "door_1")[0]?.shape.kind).toBe("group");
    expect(names(eq)).toContain("handle_1");
    expect(names(eq)).not.toContain("window_1");
    expect(names(eq)).toContain("window_2");
  });

  it("a height given to the group moves it together; one given to a part, only that part", () => {
    const was = changed("estantería", {}, RACK);
    const all = changed("estantería", { shelf: { z: 300 } }, RACK);
    const one = changed("estantería", { shelf_2: { z: 300 } }, RACK);
    const step = sizeOf(was, "shelf_2").low - sizeOf(was, "shelf_1").low;
    expect(sizeOf(all, "shelf_1").low).toBeCloseTo(300);
    expect(sizeOf(all, "shelf_2").low).toBeCloseTo(300 + step);
    expect(sizeOf(one, "shelf_2").low).toBeCloseTo(300);
    expect(sizeOf(one, "shelf_3").low).toBeCloseTo(sizeOf(was, "shelf_3").low);
  });

  it("says what it cannot do", () => {
    const { notes } = drawEquipment(
      changed("mesón", {
        leg_1: { surface: { kind: "grid" } },
        door: { surface: { kind: "grid" } },
        top: { material: "unobtainium" },
      }),
    ).made;
    expect(notes).toHaveLength(3);
    expect(notes.join(" ")).toMatch(/no es una lámina.*no tiene.*puerta|unobtainium/);
  });
});

describe("an added part", () => {
  const shape = {
    kind: "box",
    x: { at: "end", gap: 100, size: 50 },
    y: { at: "start", size: 20 },
    z: { at: "after", size: 400 },
  } as const;
  const at = (w: number) =>
    changed("mesón", { screen: { shape } }, { footprint: { w, d: 700 }, height: 900 });

  it("stays at its distance from the edge when the piece grows", () => {
    for (const w of [1200, 2400]) {
      const { x, y, z } = boxOf(at(w), partsOf(at(w), "screen"));
      expect(x[1]).toBeCloseTo(w / 2 - 100);
      expect(x[1] - x[0]).toBeCloseTo(50);
      expect(y[0]).toBeCloseTo(-350);
      expect(z).toEqual([900, 1300]);
    }
  });

  it("repeats and can be made of rods; it is one solid", () => {
    const eq = changed("mesón", {
      rod: {
        shape: {
          kind: "tube",
          x: { at: "start", gap: 50, size: 20 },
          y: { at: "center", size: 20 },
          z: { at: "after", size: 300 },
          repeat: { along: "x", count: 5 },
        },
      },
      tray: {
        shape: {
          kind: "box",
          x: { at: "center", size: 600 },
          y: { at: "center", size: 400 },
          z: { at: "after", gap: 350, size: 20 },
        },
        surface: { kind: "grid", pitch: 50 },
        material: "cobre",
      },
    });
    const [rods] = partsOf(eq, "rod");
    const places = piecesOf(eq, rods!).map((b) => b.x[0]);
    expect(places[0]).toBeCloseTo(-550);
    expect(places[4]).toBeCloseTo(530);
    expect(partsOf(eq, "rod")).toHaveLength(1);
    expect(sizeOf(eq, "tray")).toMatchObject({ x: 600, y: 400 });
    expect(partsOf(eq, "tray")[0]).toMatchObject({ material: "cobre", shape: { kind: "group" } });
    expectSound([...partsOf(eq, "rod"), ...partsOf(eq, "tray")]);
  });
});

describe("material", () => {
  const eq = changed("mesón", { top: { material: "cobre" } });
  it("changes the hash and not the shape", () => {
    const [before, after] = [changed("mesón", {}), eq].map((e) => partsOf(e, "top")[0]!);
    expect(after!.shape).toEqual(before!.shape);
    expect(after!.hash).not.toBe(before!.hash);
  });
  it("goes under the finishes of the scene and over the usual look", () => {
    const solid = partsOf(eq, "top")[0]!;
    const scene = emptyScene("p");
    const known = { ...solid, material: "acero_inoxidable" };
    expect(resolveFinish(scene, known, "top").material).toBe(materialOf("acero_inoxidable"));
    const unknown = { ...solid, material: "unobtainium" };
    expect(resolveFinish(scene, unknown, "top").material).toBe(lookMaterial(solid.look));
    const chosen = { ...scene, materials: { e1: { material: "pintura_blanca" } } };
    expect(resolveFinish(chosen, known, "top").material).toBe(materialOf("pintura_blanca"));
  });
});

describe("every surface in every part of every kind", () => {
  it.each(EQUIPMENT_KINDS)(
    "%s",
    (kind) => {
      const label = LABELS[kind];
      for (const part of names(changed(label, {}))) {
        for (const surface of Surface.shape.kind.options) {
          const eq = changed(label, { [part]: { surface: { kind: surface, pitch: 60 } } });
          const solids = partsOf(eq, part);
          expect(solids.length, part).toBeGreaterThan(0);
          expectSound(solids);
        }
      }
    },
    30_000,
  );
});
