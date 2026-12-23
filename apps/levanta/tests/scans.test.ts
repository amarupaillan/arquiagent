import { type RecognisedRoom, SurveyResultV2 } from "@arquiagent/scan-contract";
import { toSurveyResult } from "@arquiagent/scale-engine";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { inUse, measured, settle } from "../src/logic/conversation.ts";
import { exampleResult } from "../src/logic/example.ts";
import { addPhoto } from "../src/logic/room.ts";
import { resultOf, scansOf } from "../src/logic/scans.ts";
import { element, empty, NOW, ORG, readyRoom, ROOM, SCAN } from "./kitchen.ts";

const USER = "44444444-4444-4444-8444-444444444444";
const JOB = "55555555-5555-4555-8555-555555555555";
const expires_at = Math.floor(Date.now() / 1000) + 3600;
const token = ["{}", JSON.stringify({ sub: USER, exp: expires_at }), "x"]
  .map((part) => Buffer.from(part).toString("base64url"))
  .join(".");
const session = JSON.stringify({
  access_token: token,
  refresh_token: "r",
  token_type: "bearer",
  expires_in: 3600,
  expires_at,
  user: { id: USER },
});

type Row = Record<string, unknown>;
const UNIQUE: Record<string, string[]> = {
  survey: ["id"],
  scan: ["id"],
  scale_version: ["scan_id", "seq"],
  survey_version: ["survey_id", "seq"],
};

/** The real client against tables in memory: enough of the API for what the app asks. */
function world(tables: Record<string, Row[]> = {}, signedIn = true) {
  const requests: string[] = [];
  const down = { status: 0, code: "", left: 0 };
  const client = createClient("https://ejemplo.invalid", "sb_publishable_prueba", {
    auth: {
      storageKey: "s",
      autoRefreshToken: false,
      storage: {
        getItem: async () => (signedIn ? session : null),
        setItem: async () => {},
        removeItem: async () => {},
      },
    },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        const name = url.pathname.replace("/rest/v1/", "");
        const profile =
          request.headers.get("content-profile") ?? request.headers.get("accept-profile");
        requests.push(`${request.method} ${profile ?? "public"}.${name}`);
        expect(request.headers.get("authorization")).toBe(`Bearer ${token}`);
        if (down.left > 0) {
          down.left--;
          if (down.status === 0) throw new TypeError("Network request failed");
          return Response.json({ code: down.code, message: "x" }, { status: down.status });
        }
        if (name.startsWith("rpc/")) return Response.json(JOB);
        const table = (tables[name] ??= []);
        if (request.method === "POST") {
          const row = (await request.json()) as Row;
          const keys = UNIQUE[name] ?? [];
          if (table.some((one) => keys.every((key) => one[key] === row[key]))) {
            return Response.json({ code: "23505", message: "duplicate" }, { status: 409 });
          }
          table.push(row);
          return new Response(null, { status: 201 });
        }
        let rows = [...table];
        for (const [key, value] of url.searchParams) {
          if (value.startsWith("eq.")) rows = rows.filter((row) => row[key] === value.slice(3));
        }
        if (url.searchParams.get("order") === "seq.desc") {
          rows.sort((a, b) => Number(b.seq) - Number(a.seq));
        }
        return Response.json(rows.slice(0, Number(url.searchParams.get("limit") ?? 9)));
      },
    },
  });
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  return { tables, requests, down, scans: scansOf(client, newId) };
}

const photographed = () =>
  ["f001", "f002"].reduce((all, id) => addPhoto(all, { id, heading: null, below: 0 }), empty());
const member = { membership: [{ user_id: USER, org_id: ORG, role: "admin" }] };

describe("creating the scan", () => {
  it("leaves the room and the scan in the person's organisation, and twice is once", async () => {
    const { tables, requests, scans } = world(structuredClone(member));
    expect(await scans.createScan(photographed())).toEqual({ org: ORG });
    expect(await scans.createScan(photographed())).toEqual({ org: ORG });
    expect(tables.survey).toEqual([
      { id: ROOM, org_id: ORG, name: "Cocina", surveyed_on: "2026-12-22" },
    ]);
    expect(tables.scan).toEqual([{ id: SCAN, org_id: ORG, survey_id: ROOM, photo_count: 2 }]);
    await scans.requestModel(SCAN);
    expect(requests.at(-1)).toBe("POST levanta.rpc/request_scan");
  });

  it("without an organisation there is nowhere to leave it", async () => {
    await expect(world().scans.createScan(photographed())).rejects.toMatchObject({
      kind: "refused",
    });
  });

  it.each([
    [0, "", "network"],
    [503, "", "network"],
    [401, "PGRST303", "session"],
    [403, "42501", "refused"],
  ])("status %i %s is %s", async (status, code, kind) => {
    const { down, scans } = world(structuredClone(member));
    // The client itself tries some of them again.
    Object.assign(down, { status, code, left: 99 });
    await expect(scans.requestModel(SCAN)).rejects.toMatchObject({ kind });
  });

  it("without a session it does not even ask", async () => {
    const { requests, scans } = world({}, false);
    await expect(scans.createScan(photographed())).rejects.toMatchObject({ kind: "session" });
    await expect(scans.progress(SCAN)).rejects.toMatchObject({ kind: "session" });
    expect(requests).toEqual([]);
  });
});

const { geometry } = exampleResult(false);
const guess = (mm: number) => ({ mm, estimada: { error_mm: 10, referencia: null } });
const vano = { desde: guess(1), ancho: guess(1), alto: guess(1), antepecho: guess(0) };
const recognised: RecognisedRoom = {
  version: 1,
  mm_per_unit: 1000,
  vanos: [
    { ...vano, muro: 5, tipo: "puerta", bisagra: "derecha" },
    { ...vano, muro: 4, tipo: "ventana", bisagra: "izquierda" },
  ],
  equipos: [
    {
      id: "e1",
      nombre: "horno convector",
      x: 320,
      y: 1600,
      giro: 90,
      ancho: guess(720),
      fondo: guess(640),
      alto: guess(1360),
      base: guess(0),
      confirmado: false,
    },
  ],
  instalaciones: [],
  names: { b1: "el horno" },
  avisos: [],
};

describe("how it goes", () => {
  const scan = (over: Row) => ({
    id: SCAN,
    error_code: null,
    job_id: JOB,
    geometry: null,
    ...over,
  });
  const at = (over: Row, job = "running", models: Row[] = []) =>
    world({
      scan: [scan(over)],
      job: [{ id: JOB, status: job }],
      scan_model: models.map((one) => ({ scan_id: SCAN, ...one })),
    }).scans.progress(SCAN);
  const ready = { status: "ready", geometry };

  it("the shape, then the equipment while the job goes on, and then it is ready", async () => {
    expect(await at({ status: "queued" })).toEqual({ step: "shape" });
    expect(await at({ status: "running" })).toEqual({ step: "shape" });
    expect(await at(ready)).toEqual({ step: "equipment" });
    const done = await at(ready, "running", [{ built: { room: recognised } }]);
    expect(done).toMatchObject({
      step: "ready",
      result: { names: { b1: "el horno" }, unsized: "un horno", sheet: null },
    });
  });

  it("when nobody recognised anything it is ready all the same, without names", async () => {
    expect(await at(ready, "done")).toMatchObject({
      step: "ready",
      result: { names: {}, unsized: null, recognised: null },
    });
    expect(await at({ ...ready, job_id: null })).toMatchObject({ step: "ready" });
  });

  it("says why it failed", async () => {
    expect(await at({ status: "failed", error_code: "FEW_PHOTOS" })).toEqual({
      step: "failed",
      code: "FEW_PHOTOS",
    });
    expect(await world().scans.progress(SCAN)).toEqual({ step: "failed", code: null });
    expect(await at({ ...ready, geometry: {} }, "done")).toMatchObject({ code: "BAD_GEOMETRY" });
  });

  it("what belongs to another scan, or is damaged, is left out", () => {
    for (const built of [{ room: { ...recognised, vanos: [] } }, { room: 3 }, null, undefined]) {
      expect(resultOf(geometry, built).recognised).toBeNull();
    }
  });
});

describe("leaving the size in ArquiAgent", () => {
  const sized = (mm: number) => {
    const room = { ...readyRoom(), result: resultOf(geometry, { room: recognised }) };
    const wall = element("m6");
    const { a, b } = wall.longest;
    const ends = { a: { point: a, byHand: false }, b: { point: b, byHand: false } };
    const settled = settle(
      measured(room, { element: wall, ...ends, mm, tool: "laser", zoom: 1 }),
      NOW,
    );
    const version = inUse(settled);
    if (!version) throw new Error("no size");
    return { version, result: toSurveyResult(geometry, version, recognised) };
  };
  const there = () => world({ scan: [{ id: SCAN, org_id: ORG }] });

  it("keeps the scale and what ArquiAgent reads, with the oven at its real size", async () => {
    const { tables, scans } = there();
    await scans.saveSize(empty(), sized(5000));
    expect(tables.scale_version).toMatchObject([
      { scan_id: SCAN, org_id: ORG, seq: 1, provisional: false },
    ]);
    const [version] = tables.survey_version ?? [];
    expect(version).toMatchObject({
      survey_id: ROOM,
      seq: 1,
      schema_version: 2,
      piece: { scan_id: SCAN, scale_seq: 1 },
    });
    const result = SurveyResultV2.parse(version?.result);
    expect(result.equipos.map(({ nombre, alto }) => [nombre, Math.round(alto.mm)])).toEqual([
      ["horno convector", 1700],
    ]);
    expect(result.muros[5]).toEqual({ mm: 5000, con: "laser" });
  });

  it("the same twice is one version; another measure is the next one", async () => {
    const { tables, scans } = there();
    await scans.saveSize(empty(), sized(5000));
    await scans.saveSize(empty(), sized(5000));
    expect(tables.survey_version).toHaveLength(1);
    await scans.saveSize(empty(), sized(5100));
    expect(tables.scale_version?.map(({ seq }) => seq)).toEqual([1, 2]);
    expect(tables.survey_version?.map(({ piece }) => piece)).toEqual([
      { scan_id: SCAN, scale_seq: 1 },
      { scan_id: SCAN, scale_seq: 2 },
    ]);
  });

  it("a scan that is not in the account is not invented", async () => {
    await expect(world().scans.saveSize(empty(), sized(5000))).rejects.toMatchObject({
      kind: "refused",
    });
  });
});
