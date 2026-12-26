import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { SEEDED, SEEDED_FOLDER, seedDemo } from "../../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../lib/demo/store";
import {
  addDocument,
  listDocuments,
  openDocument,
  removeDocument,
} from "../../lib/folders/documents";
import { listFolders } from "../../lib/folders/store";
import type { Db } from "../../lib/plans/store";

const member: Member = {
  userId: DEMO_USER.id,
  email: DEMO_USER.email,
  orgId: DEMO_ORG.id,
  role: "architect",
  displayName: null,
};
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "documentos-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", folder);
  seedDemo(demoStore());
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const db = (): Db => demoClient() as unknown as Db;
const pdf = new TextEncoder().encode("%PDF-1.7 ejemplo");
const names = async (): Promise<string[]> =>
  (await listDocuments(db(), member, SEEDED_FOLDER)).map((item) => item.name);

describe("documentos del proyecto", () => {
  it("la demostración trae un proyecto con dos planos y tres documentos, también al repetirla", async () => {
    seedDemo(demoStore());
    const [only, ...others] = (await listFolders(db(), member))!;
    expect(others).toEqual([]);
    expect(only!.planIds.toSorted()).toEqual([SEEDED.corner, SEEDED.casino].toSorted());
    expect(await names()).toHaveLength(3);
  });

  it("se sube, se abre igual y se quita de la lista", async () => {
    const id = await addDocument(db(), member, SEEDED_FOLDER, "section", {
      name: "Corte A.PDF",
      bytes: pdf,
    });
    expect(await names()).toContain("Corte A.PDF");
    const file = await openDocument(db(), member, SEEDED_FOLDER, id);
    expect(file.mime).toBe("application/pdf");
    expect(new Uint8Array(await file.data.arrayBuffer())).toEqual(pdf);
    await removeDocument(db(), member, SEEDED_FOLDER, id);
    expect(await names()).not.toContain("Corte A.PDF");
    await expect(openDocument(db(), member, SEEDED_FOLDER, id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it.each([
    ["photo", "planta.dwg", pdf, "van archivos"],
    ["section", "corte.pdf", new Uint8Array(), "vacío"],
    ["section", "corte.pdf", new TextEncoder().encode("hola"), "no es lo que dice"],
  ] as const)("en %s rechaza %s y dice por qué", async (kind, name, bytes, why) => {
    await expect(addDocument(db(), member, SEEDED_FOLDER, kind, { name, bytes })).rejects.toThrow(
      why,
    );
    expect(await names()).toHaveLength(3);
  });

  it("no sube nada a un proyecto que no existe", async () => {
    const nowhere = "00000000-0000-4000-8000-000000000000";
    await expect(
      addDocument(db(), member, nowhere, "section", { name: "a.pdf", bytes: pdf }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
