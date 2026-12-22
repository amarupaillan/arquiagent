import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Wall } from "@arquiagent/ops-schema";
import prettier from "prettier";

import { emptyPlan, PlanDoc } from "../src/plan.ts";

/** Muros de 150 con la cara interior en los puntos dados (eje a medio espesor hacia fuera). */
const T = 150;
const H = T / 2;
const wall = (
  id: string,
  a: [number, number],
  b: [number, number],
  kind: Wall["kind"] = "existing",
): Wall => ({
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: T,
  kind,
});
const byId = <V extends { id: string }>(items: V[]): Record<string, V> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

/** 5,00 × 4,00 con cielo plano a 2,40: el croquis de la prueba del 22 de diciembre. */
const simple: PlanDoc = {
  ...emptyPlan(),
  level: { ceiling_h: 2400 },
  walls: byId([
    wall("w1", [-H, -H], [5000 + H, -H]),
    wall("w2", [5000 + H, -H], [5000 + H, 4000 + H]),
    wall("w3", [-H, 4000 + H], [5000 + H, 4000 + H]),
    wall("w4", [-H, -H], [-H, 4000 + H]),
  ]),
  openings: byId([
    {
      id: "p1",
      wall_id: "w3",
      offset: 500 + H,
      width: 900,
      type: "door",
      swing: "right",
      hinge: "start",
      sill: 0,
      head: 2000,
    },
    {
      id: "v1",
      wall_id: "w1",
      offset: 1750 + H,
      width: 1500,
      type: "window",
      sill: 1000,
      head: 2000,
    },
  ]),
  spaces: byId([{ id: "r1", name: "Cocina", use: "kitchen", anchor: { x: 2500, y: 2200 } }]),
  equipment: byId([
    {
      id: "e1",
      label: "lavaplatos",
      category: "wash",
      footprint: { w: 1400, d: 700 },
      position: { x: 2500, y: 350 },
      rotation: 0,
      provisional: true,
      height: 900,
      base_z: 0,
      mount: "floor",
      state: "new",
    },
    {
      id: "e2",
      label: "cocina 4 platos",
      category: "range",
      footprint: { w: 800, d: 800 },
      position: { x: 4600, y: 1400 },
      rotation: 90,
      provisional: true,
      height: 900,
      base_z: 0,
      mount: "floor",
      state: "new",
      attach: { to: { kind: "wall", wall_id: "w2" }, gap: 0 },
    },
    {
      id: "e3",
      label: "campana",
      category: "hood",
      footprint: { w: 1000, d: 1000 },
      position: { x: 4500, y: 1400 },
      rotation: 90,
      provisional: true,
      height: 400,
      base_z: 2000,
      mount: "ceiling",
      state: "new",
      attach: { to: { kind: "equipment", equipment_id: "e2" }, gap: 0 },
    },
  ]),
  facts: {
    "level.ceiling_h": { source: "default", sure: "assumed" },
    "v1.width": { source: "sketch", sure: "read" },
    "w1.a": { source: "survey", sure: "verified", error_mm: 2 },
  },
};

/** En L, asimétrica: si algo la espeja, se nota. Cielo inclinado, cenefa cortada, obra y demolición. */
const ele: PlanDoc = {
  ...emptyPlan(),
  level: { ceiling_h: 2600 },
  walls: byId([
    wall("w1", [-H, -H], [6000 + H, -H]),
    wall("w2", [6000 + H, -H], [6000 + H, 2700 + H]),
    wall("w3", [3500 + H, 2700 + H], [6000 + H, 2700 + H]),
    wall("w4", [3500 + H, 2700 + H], [3500 + H, 4500 + H]),
    wall("w5", [-H, 4500 + H], [3500 + H, 4500 + H]),
    wall("w6", [-H, -H], [-H, 4500 + H]),
    { ...wall("w7", [3575, -H], [3575, 2700 + H], "new"), thickness: 100 },
    { ...wall("w8", [-H, 2500], [1500, 2500], "demolish"), thickness: 100 },
  ]),
  openings: byId([
    {
      id: "p1",
      wall_id: "w6",
      offset: 3200,
      width: 900,
      type: "door",
      swing: "left",
      hinge: "start",
      sill: 0,
      head: 2050,
    },
    { id: "p2", wall_id: "w7", offset: 1000, width: 1000, type: "pass", sill: 0, head: 2100 },
    { id: "v1", wall_id: "w1", offset: 800, width: 1800, type: "window", sill: 1100, head: 2100 },
  ]),
  spaces: byId([
    { id: "r1", name: "Cocina", use: "kitchen", anchor: { x: 1700, y: 1500 } },
    { id: "r2", name: "Bodega", use: "storage", anchor: { x: 4800, y: 1300 } },
  ]),
  ceilings: byId([
    {
      id: "c1",
      space_id: "r1",
      shape: {
        kind: "profile",
        origin: { x: 0, y: 0 },
        dir_deg: 90,
        points: [
          { u: 0, h: 2400 },
          { u: 4500, h: 3200 },
        ],
      },
      thickness: 100,
      state: "existing",
    },
    { id: "c2", space_id: "r2", shape: { kind: "flat", h: 2500 }, thickness: 100 },
  ]),
  soffits: byId([
    {
      id: "s1",
      polygon: [
        { x: 0, y: 0 },
        { x: 900, y: 0 },
        { x: 0, y: 900 },
      ],
      drop: 300,
      state: "new",
      edge: { kind: "chamfer", size: 40 },
    },
  ]),
  equipment: byId([
    {
      id: "e1",
      label: "refrigerador 2 puertas",
      category: "cold",
      footprint: { w: 1400, d: 800 },
      position: { x: 4700, y: 400 },
      rotation: 0,
      provisional: true,
      height: 2000,
      base_z: 0,
      mount: "floor",
      state: "existing",
      moved_from: { position: { x: 1200, y: 4100 }, rotation: 180 },
    },
  ]),
  elements: byId([
    {
      id: "k1",
      type: "column",
      path: [{ x: 2200, y: 3400 }],
      section: { kind: "rect", w: 300, d: 300 },
      base_z: 0,
      state: "existing",
    },
  ]),
};

/** Bóveda de cañón sobre 6,00 × 3,60, con campana y su ducto, que sube y después corre. */
const boveda: PlanDoc = {
  ...emptyPlan(),
  walls: byId([
    { ...wall("w1", [-H, -H], [6000 + H, -H]), height: 2400 },
    wall("w2", [6000 + H, -H], [6000 + H, 3600 + H]),
    { ...wall("w3", [-H, 3600 + H], [6000 + H, 3600 + H]), height: 2400 },
    wall("w4", [-H, -H], [-H, 3600 + H]),
  ]),
  openings: byId([
    {
      id: "p1",
      wall_id: "w4",
      offset: 500,
      width: 1600,
      type: "door",
      swing: "double",
      sill: 0,
      head: 2100,
    },
  ]),
  spaces: byId([{ id: "r1", name: "Comedor", use: "dining", anchor: { x: 2000, y: 1800 } }]),
  ceilings: byId([
    {
      id: "c1",
      space_id: "r1",
      shape: {
        kind: "profile",
        origin: { x: 0, y: 0 },
        dir_deg: 90,
        // Flecha de 900 sobre 3600: bulge = 2 · 900 / 3600. Negativo: el arco sube.
        points: [
          { u: 0, h: 2400, bulge: -0.5 },
          { u: 3600, h: 2400 },
        ],
      },
    },
  ]),
  equipment: byId([
    {
      id: "e1",
      label: "cocina 6 platos",
      category: "range",
      footprint: { w: 1200, d: 800 },
      position: { x: 4000, y: 400 },
      rotation: 0,
      provisional: true,
      height: 900,
      base_z: 0,
      mount: "floor",
    },
    {
      id: "e2",
      label: "campana",
      category: "hood",
      footprint: { w: 1500, d: 1000 },
      position: { x: 4000, y: 500 },
      rotation: 0,
      provisional: true,
      height: 400,
      base_z: 1900,
      mount: "wall",
    },
  ]),
  elements: byId([
    {
      id: "k1",
      type: "duct",
      label: "extracción",
      path: [
        { x: 4000, y: 500, z: 2300 },
        { x: 4000, y: 500, z: 2700 },
        { x: 6300, y: 500, z: 2700 },
      ],
      section: { kind: "round", diameter: 300 },
      base_z: 2300,
      state: "new",
    },
  ]),
};

export const FIXTURES = { "cocina-simple": simple, "cocina-en-l": ele, "comedor-boveda": boveda };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
  for (const [name, plan] of Object.entries(FIXTURES)) {
    const filepath = resolve(dir, `${name}.json`);
    const config = await prettier.resolveConfig(filepath);
    const json = JSON.stringify(PlanDoc.parse(plan));
    writeFileSync(filepath, await prettier.format(json, { ...config, filepath }), "utf8");
    process.stdout.write(`${name}\n`);
  }
}
