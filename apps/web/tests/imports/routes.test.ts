import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Reading } from "../../lib/imports/contract";
import { forgetReadings } from "../../lib/imports/read-kept";
import { PlanError } from "../../lib/plans/errors";
import { type Db, decide, loadPlan } from "../../lib/plans/store";
import { viewOf } from "../../lib/plans/state";
import { FakeDb } from "../fake-db";
import { reading } from "./fixture";

/** Las rutas completas, con la sesión, la base y el lector de mentira. */
const fake = vi.hoisted(() => ({
  db: null as unknown,
  reads: [] as Array<{ kind: string; request: object; size: number }>,
  answer: null as unknown,
}));
const member = {
  userId: "ana",
  orgId: "org",
  role: "architect" as const,
  email: undefined,
  displayName: null,
};
vi.mock("server-only", () => ({}));
vi.mock("../../lib/plans/api", async () => {
  const { jsonError } = await import("../../lib/http");
  const { PlanError } = await import("../../lib/plans/errors");
  const explain = (error: unknown) => {
    if (error instanceof PlanError) return error;
    throw error;
  };
  return {
    explain,
    withDrawer: async (handler: (context: object) => Promise<Response>) => {
      try {
        return await handler({ db: fake.db, member });
      } catch (error) {
        const { status, code, message } = explain(error);
        return jsonError(status, code, message);
      }
    },
  };
});
vi.mock("../../lib/imports/read-file", () => ({
  readCadFile: async (bytes: Uint8Array, kind: string, request: object) => {
    fake.reads.push({ kind, request, size: bytes.length });
    if (fake.answer instanceof Error) throw fake.answer;
    return fake.answer;
  },
  readCodeFile: async (_bytes: Uint8Array, kind: string) => {
    fake.reads.push({ kind, request: {}, size: 0 });
    return fake.answer;
  },
  photoToJpeg: async (bytes: Uint8Array) => {
    fake.reads.push({ kind: "photo", request: {}, size: bytes.length });
    return Buffer.from([0xff, 0xd8, 0xff]);
  },
}));

const { POST: read } = await import("../../app/api/planos/importar/leer/route");
const { POST: create } = await import("../../app/api/planos/importar/route");
const { POST: photo } = await import("../../app/api/planos/importar/foto/route");
const { POST: names } = await import("../../app/api/planos/importar/nombres/route");

const { POST: list } = await import("../../app/api/planos/importar/listado/route");

let base: FakeDb;
const db = (): Db => base.as("ana") as unknown as Db;
beforeEach(() => {
  base = new FakeDb();
  fake.db = base.as("ana");
  fake.reads = [];
  fake.answer = reading();
  forgetReadings();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const PDF = "%PDF-1.7\n…";
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]);
function send(
  handler: (request: Request) => Promise<Response>,
  fields: Record<string, unknown> = {},
  file: Blob = new File([PDF], "Cocina Las Lomas.pdf"),
): Promise<Response> {
  const form = new FormData();
  form.set("file", file);
  for (const [key, value] of Object.entries(fields)) {
    if (value instanceof Blob) form.set(key, value, "pagina.jpg");
    else form.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  return handler(
    new Request("http://localhost/api/planos/importar", { method: "POST", body: form }),
  );
}
const errorOf = async (response: Response): Promise<string> =>
  ((await response.json()) as { error: { message: string } }).error.message;

describe("leer", () => {
  it("con el avance pedido, contesta por líneas y al final la lectura", async () => {
    const counting = (request: Request) => {
      request.headers.set("Accept", "application/x-ndjson");
      return read(request);
    };
    const response = await send(counting);
    const last = (await response.text()).trim().split("\n").at(-1)!;
    expect(JSON.parse(last)).toEqual({ t: "done", reading: reading() });
  });

  it("devuelve la lectura y no guarda nada", async () => {
    const request = { page: 2, area: [0, 0, 10, 10], scale: { kind: "ratio", n: 50 } };
    const response = await send(read, { request });
    expect(response.status).toBe(200);
    expect((await response.json()) as Reading).toEqual(reading());
    expect(fake.reads).toEqual([{ kind: "pdf", request, size: new Blob([PDF]).size }]);
    expect(Object.values(base.tables).flat()).toEqual([]);
    expect(base.uploads).toEqual([]);
  });

  it("no molesta al lector con un archivo que no sirve, se llame como se llame", async () => {
    const revit = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 1]);
    expect(await errorOf(await send(read, {}, new File([revit], "a.rvt")))).toContain("Revit");
    expect(await errorOf(await send(read, {}, new File(["hola"], "a.dxf")))).toContain("como PDF");
    expect(await errorOf(await send(read, {}, new File(["(DWF V06.00)"], "a.dwf")))).toContain(
      "DWF",
    );
    expect((await send(read, { request: "{" })).status).toBe(400);
    expect((await send(read, { request: { path: "/etc/passwd" } })).status).toBe(400);
    expect(fake.reads).toEqual([]);
  });

  it("el tipo sale del contenido, no del nombre", async () => {
    await send(read, {}, new File(["AC1032…"], "a.pdf"));
    await send(read, {}, new File(['<svg width="9mm">'], "a.dxf"));
    await send(read, {}, new File(["PK\x03\x04"], "a.dwfx"));
    expect(fake.reads.map(({ kind }) => kind)).toEqual(["dwg", "svg", "dwfx"]);
  });

  it("muestra el motivo del lector", async () => {
    fake.answer = new PlanError(422, "CANNOT_READ", "Ese PDF tiene clave.");
    const response = await send(read);
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toBe("Ese PDF tiene clave.");
  });
});

describe("foto", () => {
  it("solo convierte HEIC y TIFF", async () => {
    const response = await send(photo, {}, new File(["II*\0"], "a.tiff"));
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(0xff, 0xd8, 0xff));
    expect((await send(photo)).status).toBe(400);
    expect(fake.reads).toHaveLength(1);
  });
});

describe("crear", () => {
  const created = async (response: Response) => {
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    return { id, plan: (await loadPlan(db(), id, "org"))! };
  };

  it("queda como propuesta pendiente sobre una hoja en blanco", async () => {
    const { plan } = await created(
      await send(create, { photo: new Blob([JPEG]), request: { page: 0 } }),
    );
    expect(plan.name).toBe("Cocina Las Lomas");
    expect(plan.current?.seq).toBe(1);
    expect(plan.base.walls).toEqual({});
    expect(Object.keys(plan.doc.walls)).toHaveLength(4);
    expect(plan.pendingId).not.toBeNull();
    expect(plan.changed).toContain("e1");
    expect(plan.doc.facts["e1.label"]?.sure).toBe("assumed");
    const [message] = plan.messages;
    expect(message).toMatchObject({
      said: "Importé Cocina Las Lomas.pdf, página 1",
      hasPhoto: true,
      reply: { outcome: "pending" },
    });
    expect(message?.reply?.understood).toContain("4 muros, 1 puerta, 1 equipo");
    expect(message?.reply?.details.warnings[0]).toContain("3,20");
    // El original y la imagen de la página, en la carpeta del plano.
    expect(base.uploads).toHaveLength(2);
    expect(base.uploads[0]).toMatch(new RegExp(`^org/${plan.id}/original-[0-9a-f-]+\\.pdf$`));
    expect(base.uploads[1]).toMatch(/croquis-.*\.jpg$/);
    expect(base.tables.proposal[0]).toMatchObject({ source: "sketch", status: "pending" });
  });

  it("al aceptarla es una versión más, y se puede deshacer", async () => {
    const { id, plan } = await created(await send(create));
    await decide(db(), member, id, "aceptar", viewOf(plan.current!.id, plan.pendingId));
    const after = (await loadPlan(db(), id, "org"))!;
    expect(after.current?.seq).toBe(2);
    expect(Object.keys(after.base.walls)).toHaveLength(4);
  });

  it("usa lo que leyó el servidor más las correcciones, nunca operaciones del navegador", async () => {
    const changes = {
      removed: ["w2"],
      names: [{ id: "e1", name: "Cocina 4 platos" }],
      openings: [{ id: "o1", type: "window" }],
    };
    const { plan } = await created(await send(create, { changes, name: "Local 2", ops: [] }));
    expect(plan.name).toBe("Local 2");
    expect(Object.keys(plan.doc.walls)).toEqual(["w1", "w3", "w4"]);
    expect(plan.doc.equipment.e1?.label).toBe("Cocina 4 platos");
    expect(plan.doc.facts["e1.label"]).toBeUndefined();
    expect(plan.doc.openings.o1?.type).toBe("window");
    expect((await send(create, { changes: { ops: [] } })).status).toBe(400);
  });

  it.each([
    ["sin escala", { status: "needs_scale", scale: null, ops: [], pieces: [], dims: [] }, "escala"],
    ["escaneado", { status: "scanned", scale: null, ops: [], pieces: [], dims: [] }, "dibujo"],
    ["con la escala en duda", { scale: { ...reading().scale!, sure: false } }, "confirmar"],
    ["sin nada", { ops: [], pieces: [] }, "No queda nada"],
    // La puerta llega sin su muro.
    ["con algo que no calza", { ops: reading().ops.slice(1) }, "no calza"],
  ] as const)("%s no crea nada", async (_, over, why) => {
    fake.answer = reading(over as unknown as Partial<Reading>);
    const response = await send(create);
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toContain(why);
    expect(Object.values(base.tables).flat()).toEqual([]);
    expect(base.uploads).toEqual([]);
  });

  it("con la escala confirmada sí", async () => {
    fake.answer = reading({ scale: { ...reading().scale!, sure: false } });
    await created(await send(create, { changes: { scale_ok: 10 } }));
  });

  it("si no se pudo guardar el archivo, el siguiente intento sigue en el mismo plano", async () => {
    base.uploadsFail = true;
    const failed = await send(create);
    expect(failed.status).toBe(503);
    const { id } = (await failed.json()) as { id: string };
    base.uploadsFail = false;
    const { id: again, plan } = await created(await send(create, { plan: id }));
    expect(again).toBe(id);
    expect(plan.pendingId).not.toBeNull();
    expect(base.tables.project).toHaveLength(1);
    // Una vez que hay una propuesta, el mismo plano no se vuelve a llenar.
    expect((await send(create, { plan: id })).status).toBe(409);
    expect(base.tables.proposal).toHaveLength(1);
  });

  it("sin la migración que acepta DWFx, el plano se crea y falta solo la copia", async () => {
    base.refusedTypes = [".dwfx"];
    fake.answer = reading({ kind: "dwfx" });
    const { plan } = await created(await send(create, {}, new File(["PK\x03\x04"], "a.dwfx")));
    expect(plan.pendingId).not.toBeNull();
    expect(base.uploads).toEqual([]);
    base.refusedTypes = [".pdf"];
    fake.answer = reading();
    expect((await send(create)).status).toBe(503);
  });

  it("si se cayó justo antes de la propuesta, no repite el mensaje", async () => {
    const insert = base.insert.bind(base);
    vi.spyOn(base, "insert").mockImplementation((table, userId, values) =>
      table === "proposal"
        ? { data: null, error: { code: "08006" } }
        : insert(table, userId, values),
    );
    const { id } = (await (await send(create)).json()) as { id: string };
    vi.mocked(base.insert).mockRestore();
    const { plan } = await created(await send(create, { plan: id }));
    expect(plan.messages).toHaveLength(1);
    expect(base.tables.revision).toHaveLength(1);
  });
});

describe("listado", () => {
  const empty = { items: [], unclear: [], columns: [], photo: false };
  it("elige cómo leerlo por lo que es", async () => {
    fake.answer = { ...empty, items: [{ code: "K1", name: "Horno" }] };
    expect((await send(list)).status).toBe(200);
    expect((await send(list, {}, new File(["PK\x03\x04"], "a.xlsx"))).status).toBe(200);
    expect(await (await send(list, {}, new File(["K1;Horno"], "a.csv"))).json()).toEqual({
      items: [{ code: "K1", name: "Horno" }],
      unclear: [],
      columns: [],
      photo: false,
    });
    expect(fake.reads.map(({ kind }) => kind)).toEqual(["pdf", "xlsx", "csv"]);
  });

  it("dice qué hacer con lo que no sirve", async () => {
    const old = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]);
    expect(await errorOf(await send(list, {}, new File([old], "a.xls")))).toContain(".xlsx");
    expect((await send(list, {}, new File(["PK\x03\x04"], "a.zip"))).status).toBe(400);
    expect(fake.reads).toEqual([]);
    fake.answer = empty;
    expect(await errorOf(await send(list))).toContain("No encontré códigos");
  });

  it("la foto va a la IA, que en la demostración no lee nada", async () => {
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
    expect((await send(list, {}, new File([JPEG], "a.jpg"))).status).toBe(422);
    vi.unstubAllEnvs();
    expect(fake.reads).toEqual([]);
  });
});

describe("nombres", () => {
  const item = (id: string, clues: string[]) => ({ id, clues, w: 900, d: 700, room: null });
  const post = (body: unknown) =>
    names(
      new Request("http://localhost/api/planos/importar/nombres", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  it("en la demostración contesta fijo, y lo que no sabe queda en null", async () => {
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
    const response = await post({ items: [item("e1", ["COC-4Q"]), item("e2", ["X-99"])] });
    expect(await response.json()).toEqual({
      names: [
        { id: "e1", name: "Cocina" },
        { id: "e2", name: null },
      ],
    });
    vi.unstubAllEnvs();
  });

  it("sin pistas, o con el plano entero, no pregunta", async () => {
    expect((await post({ items: [item("e1", [])] })).status).toBe(400);
    expect((await post({ items: [item("e1", ["A"])], doc: {} })).status).toBe(400);
    expect((await post({ items: [] })).status).toBe(400);
  });

  it("sin IA conectada lo dice", async () => {
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("ARQUIAGENT_DEMO_AI", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await post({ items: [item("e1", ["COC"])] })).status).toBe(503);
    vi.unstubAllEnvs();
  });
});
