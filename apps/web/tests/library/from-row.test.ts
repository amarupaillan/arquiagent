import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../lib/demo/store";
import { type EquipmentRow, keepRows } from "../../lib/library/from-row";
import { listProducts } from "../../lib/library/store";
import type { Db } from "../../lib/plans/store";

let dir: string;
let db: Db;
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const row = (more: Partial<EquipmentRow>): EquipmentRow => ({
  name: "Mesa de trabajo",
  brand: null,
  model: null,
  mm: null,
  ...more,
});
const from = (id: string) => ({ id, name: "Plano A" });
const own = async () => (await listProducts(db, member)).filter(({ generic }) => !generic);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "filas-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("guarda solo lo que dice la fila, por confirmar, y repetirlo no duplica", async () => {
  const rows = [
    row({ name: "Horno", brand: "Hobart", model: "HL-600", mm: { w: 750, d: 783, h: 843 } }),
    row({ mm: { w: 1200, d: 700, h: null } }),
    row({ name: "Lavafondos", brand: "Coreco" }),
  ];
  const first = await keepRows(db, member, rows, from("a"));
  expect(first.map(({ created }) => created)).toEqual([true, true, true]);
  const [oven, table, sink] = first.map(({ product }) => product);
  expect(oven).toMatchObject({
    name: "Horno HL-600",
    brand: "Hobart",
    dims: { w: 750, d: 783, h: 843 },
    confirmed: false,
  });
  // Sin el alto no se inventa: queda anotado lo que sí se sabe.
  expect(table).toMatchObject({ brand: null, dims: null, confirmed: false });
  expect(table!.facts).toEqual([
    { type: "note", spec: "La ficha dice 1200 x 700 mm, sin el alto." },
  ]);
  expect(sink).toMatchObject({ brand: "Coreco", model: null });
  const again = await keepRows(db, member, rows, from("a"));
  expect(again.map(({ created }) => created)).toEqual([false, false, false]);
  expect(again.map(({ product }) => product.id)).toEqual(first.map(({ product }) => product.id));
  expect(await own()).toHaveLength(3);
});

it("sin marca ni modelo, el de otro documento es otro; con ellos, es el mismo", async () => {
  const rows = [row({}), row({ name: "Horno", brand: "Hobart", model: "HL-600" })];
  const a = await keepRows(db, member, rows, from("a"));
  const b = await keepRows(db, member, rows, from("b"));
  expect(b.map(({ created }) => created)).toEqual([true, false]);
  expect(b[1]!.product.id).toBe(a[1]!.product.id);
});

it("al que ya estaba no le cambia nada, y dos filas iguales son uno", async () => {
  const oven = row({ name: "Horno", brand: "Hobart", model: "HL-600" });
  await keepRows(db, member, [oven], from("a"));
  const [first, second] = await keepRows(
    db,
    member,
    [
      { ...oven, mm: { w: 1, d: 2, h: 3 } },
      { ...oven, model: "HL 600" },
    ],
    from("b"),
  );
  expect(first).toMatchObject({ created: false, product: { dims: null } });
  expect(second!.product.id).toBe(first!.product.id);
  expect(await own()).toHaveLength(1);
});
