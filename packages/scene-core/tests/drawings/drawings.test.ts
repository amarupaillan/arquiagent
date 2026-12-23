import { readFileSync } from "node:fs";

import type { Equipment } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  componentOf,
  type Drawing,
  elevationPages,
  fabricationPages,
  isOwn,
  ownPieces,
  type Page,
  sectionPages,
  wallViews,
} from "../../src/drawings/index.ts";
import { P, room, wallOf } from "../room.ts";

const eq = (id: string, label: string, extra: Partial<Equipment> = {}): Equipment => ({
  id,
  label,
  footprint: { w: 1000, d: 600 },
  position: P(1000, 350),
  rotation: 0,
  provisional: true,
  ...extra,
});
const withEquipment = (...all: Equipment[]): PlanDoc =>
  room({ equipment: Object.fromEntries(all.map((e) => [e.id, e])) });

const mainOf = (page: Page | undefined): Drawing => {
  const drawing = page?.views[0]?.drawing;
  if (!drawing) throw new Error("sin dibujo");
  return drawing;
};
/** Box of everything drawn of one thing. */
const boxOf = ({ lines }: Drawing, entity: string) => {
  const points = lines.filter((l) => l.entity === entity).flatMap((l) => [l.a, l.b]);
  if (points.length === 0) return undefined;
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round);
};
const elevation = (plan: PlanDoc, wall: string): Page => {
  const id = wallViews(plan).find((v) => v.wall_ids.includes(wall))?.id;
  const page = elevationPages(plan, id)[0];
  if (!page) throw new Error(`sin elevación de ${wall}`);
  return page;
};

const ell = JSON.parse(
  readFileSync(
    new URL("../../../plan-contract/fixtures/cocina-en-l.json", import.meta.url),
    "utf8",
  ),
) as PlanDoc;

describe("elevations", () => {
  it("draws one for each face that looks into the room, clockwise from the top", () => {
    const views = wallViews(room());
    expect(views.map((v) => [v.letter, v.wall_ids[0]])).toEqual([
      ["A", "w1"],
      ["B", "w2"],
      ["C", "w3"],
      ["D", "w4"],
    ]);
    expect(new Set(views.map((v) => v.id)).size).toBe(4);
  });

  it("draws both faces of a partition inside the room", () => {
    const plan = room();
    const views = wallViews({
      ...plan,
      walls: { ...plan.walls, w5: wallOf("w5", P(3000, 0), P(3000, 2000)) },
    });
    expect(views.filter((v) => v.wall_ids.includes("w5"))).toHaveLength(2);
  });

  it("draws nothing without a closed room", () => {
    const plan = room();
    const { w1, w2 } = plan.walls;
    expect(elevationPages({ ...plan, walls: { w1, w2 } } as PlanDoc)).toEqual([]);
    expect(elevationPages(plan, "otro")).toEqual([]);
  });

  // The counter is by the left end for who looks at w1 and, turned, by the right end of w3.
  it.each([
    ["w1", P(1000, 350), 0, 450],
    ["w3", P(1000, 3650), 180, 4450],
    ["w2", P(5650, 1000), 90, 450],
    ["w4", P(350, 1000), 270, 2450],
  ] as const)("is seen from inside and not mirrored: %s", (wall, position, rotation, left) => {
    const plan = withEquipment(eq("e1", "mesón", { position, rotation, height: 900 }));
    const [x0, x1, top, bottom] = boxOf(mainOf(elevation(plan, wall)), "e1") ?? [];
    expect([x0, x1]).toEqual([left, left + 1000]);
    expect([top, bottom]).toEqual([-900, 0]);
  });

  it("does not draw what is behind something else", () => {
    const hidden = eq("back", "caja", { height: 400, base_z: 500, footprint: { w: 500, d: 200 } });
    const plan = withEquipment(
      { ...hidden, position: P(1000, 150) },
      eq("front", "refrigerador", { height: 1800, position: P(1000, 600) }),
    );
    const drawing = mainOf(elevation(plan, "w1"));
    expect(boxOf(drawing, "front")).toBeDefined();
    expect(boxOf(drawing, "back")).toBeUndefined();
  });

  it("does not draw what stands in the next room", () => {
    const base = withEquipment(eq("e1", "mesón", { position: P(5000, 350), height: 900 }));
    const plan = {
      ...base,
      walls: { ...base.walls, w5: wallOf("w5", P(3000, 0), P(3000, 4000)) },
    } as PlanDoc;
    const seenIn = elevationPages(plan)
      .filter((p) => p.id.startsWith("w1:"))
      .map((p) => boxOf(mainOf(p), "e1") !== undefined);
    expect(seenIn.sort()).toEqual([false, true]);
  });

  it("marks with ≈ a height that nobody said, and explains it", () => {
    const said = elevation(withEquipment(eq("e1", "mesón", { height: 900, base_z: 0 })), "w1");
    const unsaid = elevation(withEquipment(eq("e1", "mesón")), "w1");
    const row = (page: Page): string => page.tables[0]?.rows[0]?.join(" ") ?? "";
    expect(row(said)).not.toContain("≈");
    expect(row(unsaid)).toContain("≈");
    expect(unsaid.notes.join(" ")).toContain("≈ es una medida supuesta");
  });

  it("dimensions the length and the height of the wall as they are", () => {
    const { dims } = mainOf(elevation(room(), "w1"));
    expect(dims.map((d) => d.value)).toContain(5900);
    expect(dims.map((d) => d.text.shown)).toEqual(expect.arrayContaining(["5,90", "2,40"]));
  });
});

describe("a wall next to a thicker one", () => {
  it("does not cut the other one along", () => {
    for (const page of elevationPages(ell)) {
      const widest = Math.max(
        ...mainOf(page)
          .cuts.filter((c) => ell.walls[c.entity])
          .flatMap((c) => c.rings)
          .map((r) => Math.max(...r.map((p) => p.x)) - Math.min(...r.map((p) => p.x))),
      );
      expect(widest, page.name).toBeLessThan(700);
    }
  });
});

describe("a sloped ceiling", () => {
  // 2400 at w1, 3200 at w3.
  const sloped = {
    ...withEquipment(eq("e1", "mesón", { height: 900 })),
    ceilings: {
      c1: {
        id: "c1",
        polygon: [P(0, 0), P(6000, 0), P(6000, 4000), P(0, 4000)],
        shape: {
          kind: "profile",
          dir_deg: 90,
          origin: P(0, 0),
          points: [
            { u: 0, h: 2400 },
            { u: 4000, h: 3200 },
          ],
        },
      },
    },
  } as unknown as PlanDoc;

  it.each(["w1", "w3"])(
    "is drawn at the height it has at the wall, as the dimension: %s",
    (wall) => {
      const { cuts, dims } = mainOf(elevation(sloped, wall));
      const under = Math.max(
        ...cuts
          .filter((c) => c.entity === "c1")
          .flatMap((c) => c.rings.flat())
          .map((p) => p.y),
      );
      const heights = dims.filter((d) => d.a.x === d.b.x).map((d) => d.value);
      expect(heights.some((h) => Math.abs(h + under) < 5)).toBe(true);
    },
  );
});

describe("sections", () => {
  const plan = withEquipment(eq("e1", "mesón", { height: 900 }));
  const line = { a: P(-200, 2000), b: P(6200, 2000) };

  it("looks to the left of the line and, turned, to the other side mirrored", () => {
    const one = mainOf(sectionPages(plan, line)[0]);
    const other = mainOf(sectionPages(plan, { ...line, flip: true })[0]);
    const [left] = boxOf(one, "e1") ?? [];
    expect(left).toBe(700);
    // Looking the other way the counter is behind who looks.
    expect(boxOf(other, "e1")).toBeUndefined();
    expect(one.cuts.length).toBeGreaterThanOrEqual(2);
  });

  it("goes through what is on the line with a heavy line", () => {
    const { lines } = mainOf(sectionPages(plan, { a: P(-200, 350), b: P(6200, 350) })[0]);
    expect(lines.some((l) => l.entity === "e1" && l.heavy)).toBe(true);
  });

  it("does not depend on which end was drawn first, except for the side", () => {
    const back = mainOf(sectionPages(plan, { a: line.b, b: line.a, flip: true })[0]);
    expect(boxOf(back, "e1")?.slice(2)).toEqual([-900, 0]);
  });

  it("gives nothing for a dot or a line away from the plan", () => {
    expect(sectionPages(plan, { a: P(100, 100), b: P(100, 100) })).toEqual([]);
    expect(sectionPages(plan, { a: P(90000, 0), b: P(95000, 0) })).toEqual([]);
  });

  it("follows a sloped ceiling", () => {
    const sloped = {
      ...room(),
      ceilings: {
        c1: {
          id: "c1",
          polygon: [P(0, 0), P(6000, 0), P(6000, 4000), P(0, 4000)],
          shape: {
            kind: "profile",
            dir_deg: 0,
            origin: P(0, 0),
            points: [
              { u: 0, h: 2400 },
              { u: 6000, h: 3000 },
            ],
          },
        },
      },
    } as unknown as PlanDoc;
    const { cuts } = mainOf(sectionPages(sloped, line)[0]);
    const top = Math.min(...cuts.flatMap((c) => c.rings.flat()).map((p) => p.y));
    expect(top).toBeLessThanOrEqual(-2990);
  });
});

describe("fabrication", () => {
  it("is only for our own, never for a brand, what is there or what goes away", () => {
    const counter = eq("e1", "mesón de trabajo");
    expect(isOwn(counter)).toBe(true);
    expect(isOwn(eq("e2", "repisa mural"))).toBe(true);
    expect(isOwn(eq("e3", "mesa central"))).toBe(true);
    expect(isOwn(eq("e4", "horno convector"))).toBe(false);
    expect(isOwn({ ...counter, catalog_id: "x" })).toBe(false);
    expect(isOwn({ ...counter, state: "existing" })).toBe(false);
    expect(isOwn({ ...counter, state: "demolish" })).toBe(false);
    const plan = withEquipment(counter, eq("e4", "horno convector"));
    expect(ownPieces(plan).map((e) => e.id)).toEqual(["e1"]);
    expect(fabricationPages(plan, "e4")).toEqual([]);
  });

  it.each(["mesón de trabajo", "mesa central", "repisa mural", "estantería"])(
    "lists every part, and names each row once on the drawing: %s",
    (label) => {
      const plan = withEquipment(eq("e1", label));
      const [page] = fabricationPages(plan);
      const rows = page?.tables[0]?.rows ?? [];
      const count = rows.reduce((sum, r) => sum + Number(r[2]), 0);
      expect(count).toBe(componentOf(plan, "e1")?.parts.length);
      const balloons = page?.views.flatMap((v) => v.drawing.balloons.map((b) => b.text)) ?? [];
      expect(balloons.sort()).toEqual(rows.map((r) => r[0]));
    },
  );

  it("says what is missing before making it", () => {
    const [page] = fabricationPages(withEquipment(eq("e1", "mesón de trabajo")));
    expect(page?.warning).toMatch(/^NO FABRICAR TODAVÍA\. Falta confirmar el alto/);
    expect(page?.warning).toContain("material");
    expect(page?.tables[0]?.rows.every((r) => r[3]?.includes("≈") && r[4]?.includes("≈"))).toBe(
      true,
    );
  });

  it("says the material that was chosen in the plan, part by part or for all of it", () => {
    const plan = withEquipment(eq("e1", "mesón de trabajo"));
    const materials = (finishes: NonNullable<PlanDoc["finishes"]>) =>
      new Map(componentOf({ ...plan, finishes }, "e1")?.parts.map((p) => [p.id, p.material]));
    const top = materials({ "e1/top": { material: "granito-negro" } });
    expect(top.get("top")).toBe("Granito negro");
    expect([...top].filter(([id]) => id !== "top").every(([, m]) => m.includes("≈"))).toBe(true);
    const all = { ...plan, finishes: { e1: { material: "roble" } } };
    expect(componentOf(all, "e1")?.parts.every((p) => p.material === "Madera de roble")).toBe(true);
    expect(componentOf(all, "e1")?.missing.at(-1)).toBe("el espesor del material");
    expect(componentOf(plan, "e1")?.missing.at(-1)).toBe("el material y su espesor");
  });

  it("does not depend on where the piece stands or how it is turned", () => {
    const at = (extra: Partial<Equipment>) =>
      fabricationPages(withEquipment(eq("e1", "mesón de trabajo", { height: 900, ...extra })));
    expect(at({ position: P(3000, 2000), rotation: 37 })).toEqual(at({}));
  });
});

describe("the paper", () => {
  const plans: [string, PlanDoc][] = [
    ["room", withEquipment(eq("e1", "mesón"), eq("e2", "repisa mural", { base_z: 1500 }))],
    ["L kitchen", ell],
  ];

  it.each(plans)("everything fits inside the frame at a scale of the ruler: %s", (_, plan) => {
    const line = { a: P(-500, 1500), b: P(9000, 1500) };
    const pages = [...elevationPages(plan), ...fabricationPages(plan), ...sectionPages(plan, line)];
    expect(pages.length).toBeGreaterThan(4);
    for (const page of pages) {
      const strip = page.margin + page.title_height;
      for (const v of page.views) {
        expect(v.x).toBeGreaterThanOrEqual(page.margin);
        expect(v.y).toBeGreaterThanOrEqual(strip);
        expect(v.x + v.width).toBeLessThanOrEqual(page.paper.width - page.margin);
        expect(v.y + v.height).toBeLessThanOrEqual(page.paper.height - page.margin);
        const { bounds, lines } = v.drawing;
        expect((bounds.max_x - bounds.min_x) / v.scale).toBeCloseTo(v.width, 6);
        for (const p of lines.flatMap((l) => [l.a, l.b])) {
          expect(p.x).toBeGreaterThanOrEqual(bounds.min_x - 0.01);
          expect(p.x).toBeLessThanOrEqual(bounds.max_x + 0.01);
          expect(p.y).toBeGreaterThanOrEqual(bounds.min_y - 0.01);
          expect(p.y).toBeLessThanOrEqual(bounds.max_y + 0.01);
        }
      }
      expect(JSON.stringify(page)).not.toMatch(/NaN|null/);
    }
  });

  it("gives the same page alone or with the others", () => {
    const all = elevationPages(ell);
    expect(elevationPages(ell, all[2]?.id)).toEqual([all[2]]);
  });
});

describe("what the review found", () => {
  const facts = (...keys: string[]) =>
    Object.fromEntries(
      keys.map((k) => [k, { source: "survey", sure: "assumed" }]),
    ) as unknown as PlanDoc["facts"];
  const shown = (page: Page | undefined): string[] => mainOf(page).dims.map((d) => d.text.shown);
  const levels = (page: Page | undefined): string[] => mainOf(page).texts.map((t) => t.text);
  const line = { a: P(-200, 2000), b: P(6200, 2000) };

  it("dimensions the equipment next to a column that is inside the wall", () => {
    const plan = {
      ...withEquipment(eq("e1", "mesón", { height: 900, base_z: 0 })),
      elements: {
        p1: {
          id: "p1",
          type: "column",
          path: [P(4000, 0)],
          section: { kind: "rect", w: 400, d: 400 },
          base_z: 0,
        },
      },
    } as unknown as PlanDoc;
    const page = elevation(plan, "w1");
    expect(page.tables[0]?.rows.map((r) => r[1])).toContain("Pilar");
    expect(shown(page)).toContain("1,00");
    expect(levels(page)).toContain("+0,90");
  });

  it("marks the measures of walls, openings and equipment that were assumed", () => {
    const plan = withEquipment(eq("e1", "mesón", { height: 900, base_z: 0 }));
    const door = { id: "o1", wall_id: "w1", offset: 3000, width: 900, type: "door", head: 2050 };
    const all = { ...plan, openings: { o1: door } } as unknown as PlanDoc;
    expect(shown(elevation(all, "w1")).join()).not.toContain("≈");
    const of = (key: string) => shown(elevation({ ...all, facts: facts(key) }, "w1"));
    expect(of("w1.length")).toContain("≈ 5,90");
    expect(of("o1.width")).toContain("≈ 0,90");
    expect(of("e1.footprint")).toContain("≈ 1,00");
    const cut = (key: string) => shown(sectionPages({ ...all, facts: facts(key) }, line)[0]);
    expect(cut("w1.length")).toContain("≈ 5,90");
    expect(cut("w2.length")).toContain("5,90");
    expect(cut("w2.thickness")).toContain("≈ 0,10");
  });

  it("marks what hangs from a ceiling that nobody measured", () => {
    const soffits = {
      s1: { id: "s1", polygon: [P(0, 0), P(2000, 0), P(2000, 600), P(0, 600)], drop: 300 },
    };
    const plan = { ...room(), level: {}, soffits } as unknown as PlanDoc;
    expect(elevation(plan, "w1").tables[0]?.rows[0]?.[3]).toBe("≈ 2,10");
    expect(levels(elevation(plan, "w1"))).toContain("≈ +2,10");
  });

  it("uses one zero for all the heights of a section, and says which", () => {
    const base = withEquipment(eq("e1", "mesón", { height: 900, base_z: 0 }));
    const plan = {
      ...base,
      spaces: { r1: { ...base.spaces.r1, floor_z: 200 } },
    } as unknown as PlanDoc;
    const [page] = sectionPages(plan, { a: P(-200, 350), b: P(6200, 350) });
    expect(levels(page)).toEqual(expect.arrayContaining(["+0,20", "+1,10", "+2,40"]));
    expect(levels(page)).not.toContain("+0,00");
    expect(page?.notes.join(" ")).toContain("±0,00");
    expect(levels(elevation(plan, "w1"))).toEqual(
      expect.arrayContaining(["+0,00", "+0,90", "+2,20"]),
    );
  });

  it("dimensions the ceiling that is drawn where two zones overlap", () => {
    const flat = (id: string, x0: number, x1: number, h: number) => ({
      id,
      polygon: [P(x0, 0), P(x1, 0), P(x1, 4000), P(x0, 4000)],
      shape: { kind: "flat", h },
    });
    const plan = {
      ...room(),
      ceilings: { c1: flat("c1", 0, 6000, 2300), c2: flat("c2", 0, 2000, 2600) },
    } as unknown as PlanDoc;
    expect(shown(sectionPages(plan, line)[0])).toContain("2,30");
  });

  it("dimensions the height of a low wall", () => {
    const plan = room();
    const low = wallOf("w5", P(3000, 0), P(3000, 2000), { height: 1100 });
    const all = { ...plan, walls: { ...plan.walls, w5: low } } as PlanDoc;
    expect(shown(elevation(all, "w5"))).toContain("1,10");
  });

  it("says when nobody confirmed how high a shelf goes", () => {
    const plan = {
      ...withEquipment(eq("e1", "repisa mural", { base_z: 1500, height: 300 })),
      facts: { "e1.base_z": { sure: "assumed" } },
    } as unknown as PlanDoc;
    const [page] = fabricationPages(plan);
    expect(page?.notes[0]).toContain("Va a ≈ 1500 mm del piso.");
    expect(page?.warning).toContain("a qué altura va");
  });

  it("draws a piece with a measure out of the ordinary without losing the others", () => {
    const plan = withEquipment(
      eq("e1", "mesón", { height: 900 }),
      eq("e2", "mesón", { footprint: { w: 5000, d: 5000 }, height: 15000 }),
    );
    expect(fabricationPages(plan)).toHaveLength(2);
  });

  it("cuts a crowded kitchen without going over every face for every line", () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      eq(`e${i}`, ["mesón", "cocina 6 quemadores", "refrigerador 2 puertas"][i % 3] as string, {
        footprint: { w: 380, d: 300 },
        height: 900,
        position: P(300 + (i % 15) * 385, 300 + 800 * Math.floor(i / 15)),
      }),
    );
    const start = process.cpuUsage();
    expect(
      sectionPages(withEquipment(...many), { a: P(-200, 3900), b: P(6200, 3900) }),
    ).not.toEqual([]);
    // Tiempo de procesador, y no de reloj: con otras pruebas al lado el reloj miente.
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(4000);
  }, 20_000);

  it("goes on with a long list on another sheet", () => {
    const many = Array.from({ length: 90 }, (_, i) =>
      eq(`e${i}`, `caja ${i}`, {
        footprint: { w: 300, d: 200 },
        height: 200,
        base_z: 250 * Math.floor(i / 15),
        position: P(300 + (i % 15) * 380, 150),
      }),
    );
    const pages = sectionPages(withEquipment(...many), line);
    expect(pages.length).toBeGreaterThan(1);
    const rows = pages.flatMap((p) => p.tables.flatMap((t) => t.rows.map((r) => r[0])));
    expect(rows).toEqual(rows.map((_, i) => String(i + 1)));
    expect(rows.length).toBeGreaterThan(75);
    for (const page of pages) {
      for (const t of page.tables) {
        const bottom = t.y - (t.rows.length + 1) * t.row_height;
        expect(bottom).toBeGreaterThan(page.margin + page.title_height);
      }
    }
  });
});

it("a lamp that the section crosses is drawn as a thing, and not as a wall", () => {
  const light = { id: "l1", kind: "panel", position: P(1500, 1500), kelvin: 4000 } as const;
  const line = { a: P(1500, -500), b: P(1500, 4000), flip: false };
  const [page] = sectionPages({ ...room(), lights: { l1: light } }, line);
  const drawing = mainOf(page);
  const own = [...drawing.lines, ...drawing.cuts].filter((item) => item.entity === "l1");
  expect(own.length).toBeGreaterThan(0);
  expect(new Set(own.map((item) => item.role))).toEqual(new Set(["equipment"]));
});
