import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { ifcJob, type IfcMesh } from "../src/ifc.ts";

const wall = (id: string, ax: number, ay: number, bx: number, by: number) => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: 150,
  kind: "existing" as const,
});

const plan = (): PlanDoc => ({
  ...emptyPlan(),
  level: { ceiling_h: 2500 },
  walls: {
    w1: wall("w1", 0, 0, 4000, 0),
    w2: wall("w2", 4000, 0, 4000, 3000),
    w3: wall("w3", 4000, 3000, 0, 3000),
    w4: wall("w4", 0, 3000, 0, 0),
  },
  spaces: { r1: { id: "r1", name: "Cocina", anchor: { x: 2000, y: 1500 } } },
  openings: { v1: { id: "v1", wall_id: "w1", offset: 500, width: 900, type: "door" } },
  equipment: {
    e1: {
      id: "e1",
      catalog_id: "p1",
      label: "Horno combi",
      footprint: { w: 850, d: 840 },
      height: 800,
      mount: "floor",
      position: { x: 1000, y: 2000 },
      rotation: 0,
      provisional: false,
    },
  },
  facts: { "w1.thickness": { source: "default", sure: "assumed" } },
});

const title = { company: "PRUEBA", name: "Cocina", version: 1 };
const job = () => ifcJob(plan(), "p", title, new Map([["p1", { brand: "Marca", model: "M-1" }]]));
const item = (id: string) => job().items.find((found) => found.id === id)!;

/** Positive when the triangles face out. */
const volume = ({ points, triangles }: IfcMesh): number =>
  triangles.reduce((sum, [i, j, k]) => {
    const [a, b, c] = [points[i]!, points[j]!, points[k]!];
    const cross = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
    return sum + (a[0] * cross[0]! + a[1] * cross[1]! + a[2] * cross[2]!) / 6;
  }, 0);

describe("ifcJob", () => {
  it("gives every piece of the model its IFC class", () => {
    const classes = Object.fromEntries(job().items.map((found) => [found.id, found.ifcClass]));
    expect(classes).toMatchObject({
      w1: "IfcWall",
      v1: "IfcDoor",
      "r1:floor": "IfcSlab",
      e1: "IfcBuildingElementProxy",
    });
    expect(Object.values(classes)).toContain("IfcCovering");
    expect(job().spaces.map((space) => space.name)).toEqual(["Cocina"]);
  });

  it("sends walls and flat slabs as extrusions, with their openings", () => {
    expect(item("w1").meshes).toEqual([]);
    expect(item("w1").wall).toMatchObject({
      a: [0, 0],
      b: [4000, 0],
      thickness: 150,
      z0: 0,
      z1: 2500,
      openings: [{ id: "v1", s0: 500, s1: 1400, z0: 0 }],
    });
    expect(item("w1").wall!.elevation).toBeUndefined();
    expect(item("r1:floor").prisms).toHaveLength(1);
  });

  it("mirrors the plan, which draws y downwards, and keeps the faces looking out", () => {
    for (const found of job().items) {
      for (const mesh of found.meshes) expect(volume(mesh), found.id).toBeGreaterThan(0);
    }
    const ys = item("e1").meshes.flatMap((mesh) => mesh.points.map((p) => p[1]));
    expect(Math.max(...ys)).toBeLessThan(-1500);
    expect(job().spaces[0]!.footprint.every(([, y]) => y < 0)).toBe(true);
  });

  it("says what is provisional, where it came from, and the brand it knows", () => {
    expect(item("w1").props).toMatchObject({
      Provisional: true,
      Origen: "default",
      Certeza: "assumed",
    });
    expect(item("e1").props).toMatchObject({
      IdArquiAgent: "e1",
      Provisional: false,
      Marca: "Marca",
      Modelo: "M-1",
    });
    expect(item("e1").name).toBe("Horno combi");
  });
});

describe("un muro con terminación o con algo agregado", () => {
  const withWall = (component: PlanDoc["walls"][string]["component"]): PlanDoc => {
    const base = plan();
    return { ...base, walls: { ...base.walls, w1: { ...base.walls.w1!, component: component! } } };
  };
  const itemsOf = (made: PlanDoc) => ifcJob(made, "p", title).items;

  it("la capa es de lo que está construido; el revestimiento o la pintura van aparte", () => {
    const tiled = withWall({
      parts: { core: { material: "ladrillo" }, cladding: { material: "porcelanato" } },
    });
    const w1 = itemsOf(tiled).find((found) => found.id === "w1")!;
    expect(w1.wall!.material).toBe("ladrillo");
    expect(w1.props.Terminacion).toBe("porcelanato");
    const painted = itemsOf(withWall({ parts: { paint: { material: "pintura" } } }));
    expect(painted.find((found) => found.id === "w1")!.wall!.material).toBe("Muro");
  });

  it("lo agregado al muro no repite su id, y es el mismo cada vez", () => {
    const drained = withWall({
      parts: {
        drain: {
          shape: {
            kind: "box",
            x: { at: "center", size: 100 },
            y: { at: "center", size: 100 },
            z: { at: "start", gap: 300, size: 100 },
          },
        },
      },
    });
    const ids = itemsOf(drained).map((found) => found.id);
    expect(ids).toContain("w1");
    expect(ids).toContain("w1:extras");
    expect(new Set(ids).size).toBe(ids.length);
    expect(itemsOf(drained).map((found) => found.id)).toEqual(ids);
  });
});
