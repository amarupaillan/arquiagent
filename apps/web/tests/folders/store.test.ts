import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { SEEDED, seedDemo } from "../../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../lib/demo/store";
import {
  createFolder,
  listFolders,
  movePlan,
  saveFicha,
  trashFolder,
} from "../../lib/folders/store";
import type { Db } from "../../lib/plans/store";

const member: Member = {
  userId: DEMO_USER.id,
  email: DEMO_USER.email,
  orgId: DEMO_ORG.id,
  role: "architect",
  displayName: null,
};
const plan = SEEDED.simple;
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "proyectos-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", folder);
  seedDemo(demoStore());
  // Cada prueba arranca sin proyectos: el de la demostración se saca.
  demoStore().change((tables) => {
    tables.folder = [];
    for (const row of tables.project) row.folder_id = null;
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const db = (): Db => demoClient() as unknown as Db;
const idsIn = async (): Promise<string[][]> =>
  (await listFolders(db(), member))!.map((item) => item.planIds);

describe("proyectos", () => {
  it("con solo el nombre basta, y lo vacío queda sin dato", async () => {
    await createFolder(db(), member, { name: "  Casino  ", about: "", location: undefined });
    expect(await listFolders(db(), member)).toMatchObject([
      { name: "Casino", about: null, location: null, planIds: [] },
    ]);
  });

  it("sin nombre no se crea y dice qué falta", async () => {
    await expect(createFolder(db(), member, { name: "  " })).rejects.toThrow("nombre");
    expect(await listFolders(db(), member)).toEqual([]);
  });

  it("la ficha se corrige", async () => {
    const id = await createFolder(db(), member, { name: "Casino" });
    await saveFicha(db(), member, id, { name: "Casino sur", location: "Segundo piso" });
    expect(await listFolders(db(), member)).toMatchObject([
      { name: "Casino sur", location: "Segundo piso" },
    ]);
  });

  it("un plano entra, sale y vuelve a quedar suelto", async () => {
    const id = await createFolder(db(), member, { name: "Casino" });
    await movePlan(db(), member, plan, id);
    expect(await idsIn()).toEqual([[plan]]);
    await movePlan(db(), member, plan, null);
    expect(await idsIn()).toEqual([[]]);
  });

  it("no mueve a un proyecto que no existe ni un plano que no existe", async () => {
    const nowhere = "00000000-0000-4000-8000-000000000000";
    await expect(movePlan(db(), member, plan, nowhere)).rejects.toMatchObject({ status: 404 });
    await expect(movePlan(db(), member, nowhere, null)).rejects.toMatchObject({ status: 404 });
  });

  it("el arquitecto no lo manda a la papelera", async () => {
    const id = await createFolder(db(), member, { name: "Casino" });
    await expect(trashFolder(db(), member, id, true)).rejects.toMatchObject({ status: 403 });
  });

  it("sin la migración no hay proyectos y la app sigue", async () => {
    const answer = { data: null, error: { code: "PGRST205" } };
    const query: object = new Proxy(
      {},
      {
        get: (_, key) =>
          key === "then" ? (resolve: (value: unknown) => void) => resolve(answer) : () => query,
      },
    );
    const old = { from: () => query } as unknown as Db;
    expect(await listFolders(old, member)).toBeNull();
    await expect(createFolder(old, member, { name: "Casino" })).rejects.toMatchObject({
      code: "FOLDERS_NOT_READY",
    });
  });
});
