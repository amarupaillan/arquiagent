import { describe, expect, it, vi } from "vitest";

import { readPlan } from "../../components/plan/import/read-plan";
import { stepsOf } from "../../components/plan/import/notices";
import {
  lineSplitter,
  NDJSON,
  NOT_YET,
  partialReading,
  progressed,
  type ReaderEvent,
  ReaderEvent as Event,
  type StreamEvent,
} from "../../lib/imports/progress";
import { progressResponse } from "../../lib/imports/stream";
import { PlanError } from "../../lib/plans/errors";
import { reading } from "./fixture";

vi.mock("server-only", () => ({}));

const whole = reading();
const found = { walls: 0, openings: 0, equipment: 0, furniture: 0 };
const start: ReaderEvent = {
  step: "open",
  zone: null,
  zones: null,
  found,
  ops: [],
  pieces: [],
  sheet: { page: whole.page, pages: whole.pages, scale: whole.scale!, trace: whole.trace },
};
const walls: ReaderEvent = {
  step: "structure",
  zone: null,
  zones: null,
  found: { ...found, walls: 4, openings: 1 },
  ops: whole.ops.filter((op) => op.op === "wall.add" || op.op === "opening.add"),
  pieces: whole.pieces.filter((piece) => piece.kind === "wall" || piece.kind === "door"),
};
const zone = (at: number, equipment: number): ReaderEvent => ({
  step: "equipment",
  zone: at,
  zones: 8,
  found: { ...walls.found, equipment },
  ops: [],
  pieces: [],
});

describe("el avance de una lectura", () => {
  it("junta las líneas que llegan cortadas", () => {
    const lines: string[] = [];
    const split = lineSplitter((line) => lines.push(line));
    for (const piece of ['{"a"', ':1}\n\n{"b":2}', "\n"]) split(piece);
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("arma lo que hay hasta ahora y cuenta solo lo que llegó", () => {
    expect(partialReading("pdf", NOT_YET)).toBeNull();
    expect(stepsOf(NOT_YET)).toEqual(["Abriendo la hoja…"]);
    const opened = progressed(NOT_YET, Event.parse(start));
    expect(partialReading("pdf", opened)?.ops).toEqual([]);
    expect(stepsOf(opened)).toContain("Buscando muros…");
    const built = progressed(opened, Event.parse(walls));
    expect(partialReading("pdf", built)?.ops).toEqual(walls.ops);
    expect(stepsOf(built)).toEqual([
      "Muros: 4 · Puertas, ventanas y vanos: 1",
      "Buscando equipos…",
    ]);
    const third = progressed(built, Event.parse(zone(3, 57)));
    expect(third.ops).toBe(built.ops);
    expect(stepsOf(third).at(-1)).toBe("Equipos: 57 · zona 3 de 8");
    expect(stepsOf(progressed(third, zone(8, 90))).at(-1)).toBe("Buscando mobiliario…");
  });
});

const events = async (response: Response): Promise<StreamEvent[]> =>
  (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as StreamEvent);

describe("contestar con el avance", () => {
  const asked = new AbortController().signal;

  it("manda cada aviso y al final la lectura", async () => {
    const response = progressResponse(async (tell) => {
      tell(start);
      tell(walls);
      return whole;
    }, asked);
    expect(response.headers.get("content-type")).toBe(NDJSON);
    const sent = await events(response);
    expect(sent.map((event) => ("t" in event ? event.t : event.step))).toEqual([
      "beat",
      "open",
      "structure",
      "done",
    ]);
  });

  it("dice en una línea por qué no se pudo, sin contar lo de adentro", async () => {
    const refused = await events(
      progressResponse(async () => {
        throw new PlanError(422, "CANNOT_READ", "Ese archivo está dañado.");
      }, asked),
    );
    expect(refused.at(-1)).toEqual({
      t: "error",
      error: { code: "CANNOT_READ", message: "Ese archivo está dañado." },
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = await events(
      progressResponse(async () => {
        throw new Error("/home/ana/plano.pdf");
      }, asked),
    );
    expect(JSON.stringify(broken)).not.toContain("plano.pdf");
  });

  it("si la persona se va, corta la lectura", async () => {
    let stopped: AbortSignal | undefined;
    const response = progressResponse((_, signal) => {
      stopped = signal;
      return new Promise(() => undefined);
    }, asked);
    await response.body!.cancel();
    expect(stopped?.aborted).toBe(true);
  });
});

describe("pedir la lectura desde la pantalla", () => {
  const serve = (response: Response) => vi.stubGlobal("fetch", async () => response);
  const read = (seen: ReaderEvent[] = []) =>
    readPlan(new FormData(), new AbortController().signal, (event) => seen.push(event));

  it("avisa cada cosa y devuelve la lectura", async () => {
    serve(
      progressResponse(async (tell) => {
        tell(start);
        return whole;
      }, new AbortController().signal),
    );
    const seen: ReaderEvent[] = [];
    expect(await read(seen)).toEqual({ ok: true, data: whole });
    expect(seen.map((event) => event.step)).toEqual(["open"]);
  });

  it("entiende un rechazo de antes de leer y una respuesta cortada", async () => {
    serve(
      Response.json({ error: { code: "FILE", message: "Eso no es un plano." } }, { status: 400 }),
    );
    expect(await read()).toMatchObject({ ok: false, message: "Eso no es un plano." });
    serve(new Response('{"t":"beat"}\n', { headers: { "Content-Type": NDJSON } }));
    expect(await read()).toMatchObject({ ok: false });
    vi.unstubAllGlobals();
  });
});
