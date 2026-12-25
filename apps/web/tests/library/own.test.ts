import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Op } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../lib/demo/store";
import { placeProduct } from "../../lib/library/place";
import { changeProduct, listProducts, removeProduct } from "../../lib/library/store";
import type { Product } from "../../lib/library/types";
import { proposeCommand } from "../../lib/plans/commands";
import { isWorking, jobOf } from "../../lib/plans/jobs";
import { PLAN_VIEW } from "../../lib/plans/run-command";
import { viewOf } from "../../lib/plans/state";
import {
  acceptPending,
  createPlan,
  type Db,
  decide,
  loadPlan,
  sendMessage,
} from "../../lib/plans/store";

// Sobre la base de demostración: el mismo código de la app, del croquis a la librería.
let dir: string;
let db: Db;
let planId: string;
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;

// Cada prueba hace varios ciclos completos sobre el disco.
vi.setConfig({ testTimeout: 30_000 });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "propios-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
  vi.stubEnv("ARQUIAGENT_DEMO_DELAY_MS", "0");
  db = demoClient() as Db;
  planId = await createPlan(db, member, "Cocina");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const plan = async () => (await loadPlan(db, planId, member.orgId))!;
const seen = async () => {
  const now = await plan();
  return viewOf(now.current?.id ?? null, now.pendingId);
};
/** El croquis de la demostración: un recinto y un mesón de 2600 × 700. */
async function sketch(client: Db = db): Promise<void> {
  await sendMessage(client, member, planId, { said: "una cocina", photo: null, seen: null });
  await vi.waitFor(() => expect(isWorking(jobOf(planId))).toBe(false), { interval: 1 });
}
const accept = async (client: Db = db) => decide(client, member, planId, "aceptar", await seen());
const order = async (...commands: Command[]) =>
  proposeCommand(db, member, planId, {
    commands,
    view: PLAN_VIEW,
    said: "cambio",
    seen: await seen(),
    selected: [],
    source: "phrase",
  });
const raw = (...ops: Op[]): Command => ({ verb: "raw", ops });
const set = (patch: Extract<Op, { op: "equipment.set" }>["patch"]) =>
  raw({ op: "equipment.set", id: "e1", patch });
const saved = async (who: Member = member): Promise<Product[]> =>
  (await listProducts(db, who)).filter((item) => !item.generic);
const shape = ({ name, tag, dims, component }: Product) => ({ name, tag, dims, component });

describe("guardar solo lo que se hizo", () => {
  it("al aceptar y no al proponer; lo que leyó la IA queda como suyo", async () => {
    await sketch();
    expect(await saved()).toEqual([]);
    await accept();
    expect((await saved()).map(shape)).toEqual([
      {
        name: "Mesón 2600 × 700",
        tag: "ai",
        dims: { w: 2600, d: 700, h: 900 },
        component: undefined,
      },
    ]);
  });

  it("cambiar partes o medidas crea una variante y la original no cambia", async () => {
    await sketch();
    await accept();
    const [first] = await saved();
    await order(set({ component: { parts: { shelf: { surface: { kind: "grid" } } } } }));
    expect(await saved()).toHaveLength(1);
    await accept();
    const all = await saved();
    expect(all.map((item) => item.name)).toEqual([
      "Mesón 2600 × 700, de rejilla",
      "Mesón 2600 × 700",
    ]);
    expect(all[0]?.tag).toBe("own");
    expect(all[1]).toEqual(first);
  });

  it("un original leído de un plano no se deja en blanco", async () => {
    await sketch();
    await accept();
    await order(set({ label: "Horno Rational" }));
    await accept();
    await expect(order(set({ build: { blank: true }, component: null }))).rejects.toThrow(
      "no se modifica",
    );
    expect((await plan()).doc.equipment.e1?.build).toBeUndefined();
  });

  it("una pieza en blanco sin nada puesto no se guarda", async () => {
    await sketch();
    await accept();
    await order(set({ build: { blank: true }, component: null }));
    await accept();
    expect(await saved()).toHaveLength(1);
  });

  it("un mesón hecho para un horno de marca se guarda y se sigue cambiando", async () => {
    await sketch();
    await accept();
    await order(set({ label: "Mesón para horno Rational", build: { shelf: false } }));
    await accept();
    expect(await saved()).toHaveLength(2);
    expect((await saved()).map((item) => item.tag)).toEqual(["own", "ai"]);
    await order(raw({ op: "finish.set", target: "e1", finish: { material: "cobre" } }));
    await accept();
    expect(Object.keys((await plan()).doc.finishes ?? {})).toEqual(["e1"]);
  });

  it("mover, deshacer y volver a lo mismo no agrega nada", async () => {
    await sketch();
    await accept();
    await order({ verb: "move_by", id: "e1", direction: "right", mm: 100 });
    await accept();
    await order(set({ build: { shelf: false } }));
    await decide(db, member, planId, "deshacer", await seen());
    expect(await saved()).toHaveLength(1);
    await order(set({ build: { shelf: false } }));
    await accept();
    await order(set({ build: null }));
    await accept();
    expect(await saved()).toHaveLength(2);
    await decide(db, member, planId, "deshacer", await seen());
    expect(await saved()).toHaveLength(2);
  });

  it("una genérica sin cambios y un producto de verdad no se copian", async () => {
    await sketch();
    await accept();
    const now = await plan();
    const base = (await listProducts(db, member)).find((item) => item.id === "base:bin")!;
    const real: Product = { ...base, id: "real", tag: "certified", generic: false };
    const at = { x: 2500, y: 2600 };
    await order(...placeProduct(now.doc, base, { id: "b1", at })!);
    await accept();
    await order(...placeProduct((await plan()).doc, real, { id: "b2", at: { x: 1000, y: 2600 } })!);
    await accept();
    expect(await saved()).toHaveLength(1);
  });

  it("puesto desde la librería sigue siendo el mismo, y cambiado es otro", async () => {
    await sketch();
    await accept();
    const [counter] = await saved();
    const small = { ...counter!, dims: { w: 1190, d: 700, h: 900 } };
    await order(
      ...placeProduct((await plan()).doc, small, { id: "e9", at: { x: 2500, y: 2600 } })!,
    );
    await accept();
    expect((await plan()).doc.equipment["e9"]).toMatchObject({
      label: "Mesón",
      library_id: counter!.id,
      provisional: true,
    });
    expect(await saved()).toHaveLength(1);
    await order(raw({ op: "equipment.set", id: "e9", patch: { footprint: { w: 1000, d: 700 } } }));
    await accept();
    expect((await saved()).map((item) => item.name)).toContain("Mesón 1000 × 700");
  });

  it("aceptado dos veces a la vez, o en dos planos, es uno solo", async () => {
    await sketch();
    const now = await plan();
    await Promise.allSettled([acceptPending(db, member, now), acceptPending(db, member, now)]);
    expect(await saved()).toHaveLength(1);
    planId = await createPlan(db, member, "Otra");
    await sketch();
    // Esta vez el lector lo encontró en la librería.
    expect((await plan()).doc.equipment["e1"]?.library_id).toBe((await saved())[0]?.id);
    expect((await plan()).messages.at(-1)?.reply?.understood).toContain(
      "Usé «Mesón 2600 × 700» de su librería.",
    );
    await accept();
    expect(await saved()).toHaveLength(1);
  });

  it("quien solo mira no guarda, y otra organización no los ve", async () => {
    await sketch();
    await acceptPending(db, { ...member, role: "viewer" }, await plan());
    expect(await saved()).toEqual([]);
    await order(set({ build: { shelf: false } }));
    await accept();
    expect(await saved()).toHaveLength(1);
    expect(await saved({ ...member, orgId: "otra" })).toEqual([]);
  });
});

/** La base sin la migración: no conoce las columnas nuevas, ni para leer ni para guardar. */
function without(client: Db, broken: "columns" | "all"): Db {
  const answer = (code: string) => {
    const query: object = new Proxy(
      {},
      {
        get: (_target, key) =>
          key === "then"
            ? (done: (value: unknown) => unknown) =>
                Promise.resolve({ data: null, error: { code } }).then(done)
            : () => query,
      },
    );
    return query;
  };
  return {
    ...client,
    from: (table: string) => {
      const query = client.from(table as "catalog_item");
      if (table !== "catalog_item") return query;
      if (broken === "all") throw new Error("sin conexión");
      return {
        select: (columns: string) =>
          /\b(?:tag|component|build)\b/.test(columns)
            ? answer("42703")
            : query.select(columns as "id"),
        insert: (row: object) => ("tag" in row ? answer("PGRST204") : query.insert(row as never)),
      };
    },
  } as unknown as Db;
}

describe("sin la migración, o sin librería", () => {
  it("la librería se lista igual, con la etiqueta calculada", async () => {
    demoStore().change((tables) => {
      const row = { org_id: member.orgId, category: "horno", status: "draft", family: "equipment" };
      tables.catalog_item.push(
        {
          ...row,
          id: "11111111-1111-4111-8111-111111111111",
          created_at: "2026-12-22T10:00:00Z",
          brand: "Unox",
          source_key: "web:https://www.unox.com/x",
          source_url: "https://www.unox.com/x",
        },
        { ...row, id: "2", created_at: "2026-12-22T09:00:00Z", source_key: "polyhaven:x" },
      );
    });
    const old = without(db, "columns");
    const products = (await listProducts(old, member)).filter((item) => !item.generic);
    expect(products.map((item) => item.tag)).toEqual(["certified", "file"]);
  });

  it.each([
    ["columns", "library_not_migrated"],
    ["all", "library_keep_failed"],
  ] as const)("el plano se acepta igual y queda registrado (%s)", async (broken, event) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const old = without(db, broken);
    await sketch(old);
    await accept(old);
    expect((await plan()).current?.seq).toBe(2);
    expect(await saved()).toEqual([]);
    expect(log.mock.calls.flat().join()).toContain(event);
  });
});

describe("cambios en la librería", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  const unox = (more: object = {}) =>
    demoStore().change((tables) => {
      tables.catalog_item.push({
        id: ID,
        created_at: "2026-12-22T10:00:00Z",
        org_id: member.orgId,
        category: "horno",
        name: "Horno",
        family: "equipment",
        status: "draft",
        brand: "Unox",
        dims_mm: { w: 750, d: 783, h: 843 },
        source_key: "web:https://www.unox.com/x",
        source_url: "https://www.unox.com/x",
        ...more,
      });
    });
  const dims = { w: 700, d: 700, h: 700 };

  it("uno de marca no se modifica, pero se confirma y se quita", async () => {
    unox();
    for (const change of [{ dims }, { name: "Otro" }]) {
      await expect(changeProduct(db, member, ID, change)).rejects.toMatchObject({ code: "LOCKED" });
    }
    expect((await saved())[0]).toMatchObject({ name: "Horno", dims: { w: 750 } });
    await removeProduct(db, member, ID);
    unox();
    expect((await changeProduct(db, member, ID, { confirmed: true })).confirmed).toBe(true);
  });

  it("con la ficha de un distribuidor también es un original: ni en la librería ni en el plano", async () => {
    unox({
      source_key: "web:https://maigas.cl/x",
      source_url: "https://maigas.cl/x",
      brand: "Rational",
    });
    await expect(changeProduct(db, member, ID, { dims })).rejects.toMatchObject({ code: "LOCKED" });
    await sketch();
    await accept();
    const product = (await listProducts(db, member)).find((item) => item.id === ID)!;
    const at = { x: 1500, y: 1500 };
    const put = placeProduct((await plan()).doc, product, { id: "rat", at })!;
    expect((await order(...put)).kind).toBe("proposed");
    await accept();
    const wrong: Op[] = [
      { op: "finish.set", target: "rat", finish: { material: "cobre" } },
      { op: "equipment.set", id: "rat", patch: { height: 700 } },
      { op: "equipment.set", id: "rat", patch: { catalog_id: null } },
    ];
    for (const op of wrong) {
      await expect(order(raw(op)), JSON.stringify(op)).rejects.toMatchObject({ code: "CANNOT" });
    }
    // Moverlo sí se puede.
    const move: Op = { op: "equipment.move", id: "rat", position: { x: 1700, y: 1500 } };
    expect((await order(raw(move))).kind).toBe("proposed");
  });

  it("un equipo de marca leído del plano: se corrige su medida, no su forma ni su material", async () => {
    await sketch();
    const at = { x: 1500, y: 1500 };
    const footprint = { w: 850, d: 800 };
    const read: Op = {
      op: "equipment.place",
      id: "rat",
      label: "Horno Rational",
      category: "horno",
      position: at,
      rotation: 0,
      footprint,
      height: 1000,
    };
    expect((await order(raw(read))).kind).toBe("proposed");
    await accept();
    const wrong: Op[] = [
      { op: "finish.set", target: "rat", finish: { material: "cobre" } },
      { op: "equipment.set", id: "rat", patch: { build: { stand: "wall" } } },
    ];
    for (const op of wrong) {
      await expect(order(raw(op)), JSON.stringify(op)).rejects.toMatchObject({ code: "CANNOT" });
    }
    const size: Op = { op: "equipment.set", id: "rat", patch: { height: 1014 } };
    expect((await order(raw(size))).kind).toBe("proposed");
  });

  it("si la página no decía las medidas, se completan una vez", async () => {
    unox({ dims_mm: null });
    expect((await changeProduct(db, member, ID, { dims })).dims).toEqual(dims);
    await expect(changeProduct(db, member, ID, { dims })).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("a uno propio se le cambia el nombre; otra medida es otro", async () => {
    await sketch();
    await accept();
    const { id } = (await saved())[0]!;
    expect((await changeProduct(db, member, id, { name: "El largo" })).name).toBe("El largo");
    await expect(changeProduct(db, member, id, { dims })).rejects.toMatchObject({
      code: "VARIANT",
    });
  });
});
