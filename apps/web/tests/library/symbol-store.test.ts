import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../lib/demo/store";
import { filesFor, keepFile } from "../../lib/library/intake/keep";
import { changeProduct } from "../../lib/library/store";
import { keepSymbol, symbolFor, viewsOf } from "../../lib/library/symbol-store";
import type { Db } from "../../lib/plans/store";

let dir: string;
let db: Db;
let item: string;
let file: string;
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const square = (w: number, d: number) => ({ w, d, lines: [[-w / 2, d / 2, w / 2, d / 2]] });
const read = async () => ({ unit: 1, views: [square(800, 900), square(80, 70)] });
const bytes = new TextEncoder().encode("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n");

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "simbolo-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
  const kept = await keepFile(
    db,
    member,
    bytes,
    {
      target: { brand: "Hobart", model: "HL-600", name: "Horno" },
      permission: "Ana Soto, por correo",
      path: "Hobart/HL-600 2D.dxf",
    },
    {
      convert: async (_bytes, _format, _dims, tell) => {
        tell?.("flat");
        return null;
      },
    },
  );
  item = kept.product.id;
  file = (await filesFor(db, member, item))[0]!.id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("sin medidas no se elige: no habría cómo comprobarlo", async () => {
  await expect(viewsOf(db, member, item, file, read)).rejects.toThrow("complete las medidas");
  expect(await symbolFor(db, member, item)).toBeNull();
});

it("guarda la vista que calza, y elegir otra no borra la anterior", async () => {
  await changeProduct(db, member, item, { dims: { w: 800, d: 700, h: 900 } });
  expect(await viewsOf(db, member, item, file, read)).toMatchObject({
    likely: { view: 1, turn: 0 },
  });
  const first = await keepSymbol(db, member, item, { file, view: 1, turn: 0 }, read);
  expect(first.symbol).toEqual({ v: 1, w: 800, d: 700, lines: [[-400, 350, 400, 350]] });
  expect(await symbolFor(db, member, item)).toEqual(first);
  await new Promise((done) => setTimeout(done, 5));
  const second = await keepSymbol(db, member, item, { file, view: 1, turn: 2 }, read);
  expect(second.id).not.toBe(first.id);
  expect(await symbolFor(db, member, item)).toEqual(second);
  // No es un archivo que haya traído la persona.
  expect(await filesFor(db, member, item)).toHaveLength(1);
});

it("rechaza la que no calza, la que no está y el archivo que no se pudo leer", async () => {
  await changeProduct(db, member, item, { dims: { w: 800, d: 700, h: 900 } });
  const keep = (view: number, reader: Parameters<typeof keepSymbol>[4] = read) =>
    keepSymbol(db, member, item, { file, view, turn: 0 }, reader);
  await expect(keep(0)).rejects.toThrow("no calza");
  await expect(keep(7)).rejects.toThrow("no está");
  await expect(keep(0, async () => ({ why: "damaged" }))).rejects.toThrow("No pude leer");
  await expect(keep(0, async () => ({ unit: 1, views: [] }))).rejects.toThrow("no trae líneas");
  expect(await symbolFor(db, member, item)).toBeNull();
});
