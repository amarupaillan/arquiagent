import type { Op } from "@arquiagent/ops-schema";

import type { Doc } from "../src/index.ts";
import { build, pt } from "./helpers.ts";

const machine = (id: string, label: string, x: number, y: number, w: number, d: number): Op => ({
  op: "equipment.place",
  id,
  label,
  position: pt(x, y),
  rotation: 0,
  footprint: { w, d },
  height: 900,
});

/**
 * Cocina inventada con una instalación de cada tipo, una canaleta con el piso cayendo hacia ella, un
 * sector más arriba y unas gradas para llegar a él.
 */
export const installedKitchen = (): Doc =>
  build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(7000, 0), thickness: 150 },
    { op: "wall.add", id: "w2", a: pt(7000, 0), b: pt(7000, 5000), thickness: 150 },
    { op: "wall.add", id: "w3", a: pt(7000, 5000), b: pt(0, 5000), thickness: 150 },
    { op: "wall.add", id: "w4", a: pt(0, 5000), b: pt(0, 0), thickness: 150 },
    { op: "space.add", id: "s1", name: "Cocina", use: "kitchen", anchor: pt(2000, 4000) },
    machine("e1", "Lavafondos", 1000, 425, 1400, 700),
    machine("e2", "Freidora", 2600, 475, 800, 800),
    machine("e3", "Horno combi", 6200, 4300, 900, 900),
    {
      op: "service.add",
      id: "p1",
      service: "water_cold",
      host: { on: "wall", wall_id: "w1", offset: 800, side: "left", z: 600 },
      equipment_ids: ["e1"],
    },
    {
      op: "service.add",
      id: "p2",
      service: "water_hot",
      host: { on: "wall", wall_id: "w1", offset: 950, side: "left", z: 600 },
      equipment_ids: ["e1"],
    },
    {
      op: "service.add",
      id: "p3",
      service: "gas",
      host: { on: "wall", wall_id: "w1", offset: 3400, side: "left" },
      equipment_ids: ["e2"],
    },
    {
      op: "service.add",
      id: "p4",
      service: "exhaust",
      host: { on: "ceiling", at: pt(2600, 475) },
      equipment_ids: ["e2"],
    },
    {
      op: "service.add",
      id: "p5",
      service: "power",
      host: { on: "wall", wall_id: "w2", offset: 3000, side: "left", z: 1200 },
      state: "existing",
      equipment_ids: ["e3"],
    },
    {
      op: "service.add",
      id: "p6",
      service: "drain",
      host: { on: "floor", at: pt(700, 2000) },
      run: { to: pt(3300, 2000), width: 200 },
      equipment_ids: ["e1"],
    },
    {
      op: "floor_level.add",
      id: "f1",
      polygon: [pt(75, 1100), pt(4000, 1100), pt(4000, 2900), pt(75, 2900)],
      shape: { kind: "fall", z: 0, percent: 2, service_id: "p6" },
    },
    {
      op: "floor_level.add",
      id: "f2",
      polygon: [pt(5000, 75), pt(6925, 75), pt(6925, 4925), pt(5000, 4925)],
      shape: { kind: "flat", z: 300 },
    },
    {
      op: "floor_level.add",
      id: "f3",
      polygon: [pt(4300, 1500), pt(5000, 1500), pt(5000, 3000), pt(4300, 3000)],
      shape: { kind: "steps", from_z: 0, to_z: 300, dir_deg: 0, count: 2 },
    },
  ]);
