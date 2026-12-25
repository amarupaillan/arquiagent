import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AiError, type ObjectRequest, type ObjectResponse } from "@arquiagent/ai-adapter";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { SHEETS } from "../../evals/listados.ts";
import {
  type Ask,
  type Bench,
  benches,
  dressed,
  measure,
  photoTruth,
  pictures,
  reach,
  Stop,
  tableOf,
} from "../../evals/medir-run.ts";
import names from "../../evals/nombres.json" with { type: "json" };
import { type Case, runOrder, SETS } from "../../evals/ordenes-run.ts";

const folder = mkdtempSync(join(tmpdir(), "medir-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
for (const { file } of pictures()) writeFileSync(join(folder, file), "foto");

const all = benches({ drawn: folder, photos: folder });
const bench = (call: Bench["call"]): Bench => {
  const found = all.find((item) => item.call === call);
  if (!found) throw new Error(call);
  return found;
};
const reply = (output: unknown): ObjectResponse => ({
  output,
  usage: { inputTokens: 100, outputTokens: 10 },
  model: "x",
  stopReason: null,
});
let run = 0;
const options = (live: Ask, usd = 5) => ({
  live,
  folder: join(folder, `r${(run += 1)}`),
  times: 3,
  variant: "todo" as const,
  budget: { usd, used: 0 },
});
const isNew = (request: ObjectRequest): boolean => request.system.startsWith("# Tu oficio");

/** Un nombre que cumple lo que pide cada caso. */
const GOOD: Record<string, string> = {
  "COCINA 6 PLATOS": "Cocina 6 quemadores",
  "COMBI OVEN": "Horno combi",
  "WALK-IN COOLER": "Cámara de frío",
  HOTTE: "Campana",
  "ICE MAKER": "Fabricadora de hielo",
  "GREASE TRAP": "Trampa de grasa",
  "2 TAZAS": "Lavafondos 2 tazas",
  SILLA: "Silla",
  "MESA 4 PERS.": "Mesa 4 personas",
  BASURERO: "Basurero",
  "REF. 2 PTAS": "Refrigerador 2 puertas",
  MESON: "Mesón",
  DISHWASHER: "Lavavajillas de capota",
  "CARRO BANDEJERO": "Carro bandejero",
  "PREP. TABLE": "Mesón de trabajo",
  "SALAD BAR": "Barra de ensaladas",
};
const rightNames = {
  names: names.cases.map(({ clues }, index) => ({
    n: index + 1,
    name: clues.map((clue) => GOOD[clue]).find(Boolean) ?? null,
  })),
};

describe("medición de los expertos", () => {
  it("hay casos para cada llamada, con una reserva", () => {
    expect(all).toHaveLength(9);
    for (const { call, groups } of all) {
      const held = groups.flatMap(({ cases }) => cases).filter((item) => item.held);
      expect(held.length, call).toBeGreaterThan(0);
    }
  });

  it("solo cuenta lo que llega a esa llamada, y no llama a nadie para saberlo", async () => {
    for (const item of all) {
      const { groups, usd } = await reach(item, 3, "todo");
      expect(groups.length, item.call).toBeGreaterThan(0);
      expect(usd, item.call).toBeGreaterThan(0);
    }
  });

  it("compara lo de hoy con lo nuevo y dice si entra", async () => {
    const live: Ask = async (request) => reply(isNew(request) ? rightNames : { names: [] });
    const measured = await measure(bench("import_names"), options(live));
    expect(measured.rows).toHaveLength(names.cases.length);
    expect(measured.rows.every(({ after }) => after.every((verdict) => verdict === "right"))).toBe(
      true,
    );
    const table = tableOf([measured], [{ ...bench("library_photo"), missing: "faltan fotos" }]);
    expect(table).toContain("**Entra**");
    expect(table).toContain("Sin medir: faltan fotos");
    expect(table).toContain("`AI_EXPERTS=import_names`");
  });

  it("lo que empeora no entra", async () => {
    const live: Ask = async (request) => reply(isNew(request) ? { names: [] } : rightNames);
    const table = tableOf([await measure(bench("import_names"), options(live))], []);
    expect(table).toContain("No entra");
    expect(table).toContain("Nada que encender todavía.");
  });

  it("repetir la orden no vuelve a preguntar lo guardado", async () => {
    const live = vi.fn<Ask>(async () => reply(rightNames));
    const same = options(live);
    await measure(bench("import_names"), same);
    expect(live).toHaveBeenCalledTimes(6);
    await measure(bench("import_names"), same);
    expect(live).toHaveBeenCalledTimes(6);
  });

  it("al llegar al límite de uso o al tope se corta, sin poner notas", async () => {
    const spent: Ask = () => Promise.reject(new AiError("USAGE_LIMIT", "Límite."));
    await expect(measure(bench("finish"), options(spent))).rejects.toThrow(Stop);
    const live: Ask = async () => reply(rightNames);
    await expect(measure(bench("import_names"), options(live, 0))).rejects.toThrow(Stop);
  });

  it("una caída deja el caso sin nota, no como falla", async () => {
    const live: Ask = () => Promise.reject(new AiError("UPSTREAM", "Se cayó."));
    const measured = await measure(bench("import_names"), options(live));
    expect(measured.rows).toEqual([]);
    expect(measured.silent).toBe(names.cases.length);
  });

  it("copiar bien un listado saca buena nota, y correr una fila no", async () => {
    const [sheet] = SHEETS;
    const list = bench("import_code_list");
    const [group] = list.groups;
    const rows = Object.entries(sheet?.truth ?? {}).map(([code, name]) => ({ code, name }));
    expect(new Set(await group?.run(async () => reply({ items: rows })))).toEqual(
      new Set(["right"]),
    );
    const moved = rows.map(({ code }, index) => ({
      code,
      name: rows[(index + 1) % rows.length]?.name,
    }));
    expect(await group?.run(async () => reply({ items: moved }))).toContain("wrong");
  });

  it("un recorte de plano lleva sus guías y su glosario solo en lo nuevo", async () => {
    const seen: ObjectRequest[] = [];
    const live: Ask = async (request) => {
      seen.push(request);
      return reply({ answers: [] });
    };
    const measured = await measure(bench("plan_crops"), { ...options(live), times: 1 });
    expect(measured.rows.length).toBeGreaterThan(0);
    const guided = seen.filter(({ system }) => system.includes("# "));
    expect(guided).toHaveLength(seen.length / 2);
    // Las láminas públicas están en inglés: el glosario se prueba con lo escrito en un plano chileno.
    const [request] = seen;
    const group = { cases: [], query: { written: ["N.P.T. +0.15"] }, run: async () => [] };
    if (!request) throw new Error("No preguntó.");
    const { prompt } = await dressed(bench("plan_crops"), group, request, "todo");
    expect(prompt).toContain("quiere_decir");
    expect((await dressed(bench("plan_crops"), group, request, "prompt")).prompt).toBe(
      request.prompt,
    );
  });

  it("la verdad de una foto sale de su nombre", () => {
    expect(photoTruth("horno-combi-2.jpg")).toEqual({ words: ["horno", "combi"], brand: null });
    expect(photoTruth("freidora__marca-1.jpg")).toEqual({ words: ["freidora"], brand: "marca" });
  });

  it("la mejor respuesta de cada frase del asistente saca buena nota", async () => {
    const bank = SETS.asistente;
    for (const [index, item] of (bank.cases as Case[]).entries()) {
      const commands =
        typeof item.expect === "object" && "commands" in item.expect ? item.expect.commands : [];
      const beyond = commands.length === 0 ? "Es un reclamo." : null;
      const output = { commands, add: [], question: null, beyond, confidence: 0.95 };
      const { verdict } = await runOrder(item, index + 1, {
        bank,
        ask: async () => reply(output),
        model: "x",
      });
      expect(verdict, item.said).toBe("right");
    }
  });
});
