import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import type { SurveyResultV2 } from "@arquiagent/scan-contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { planExtras } from "../../components/plan/extras.ts";
import { Measures } from "../../components/surveys/measures.tsx";
import { SurveyDrawing } from "../../components/surveys/survey-drawing.tsx";
import { SurveyTile } from "../../components/surveys/survey-tile.tsx";
import type { Member } from "../../lib/auth/session.ts";
import { sheetPayload } from "../../lib/plans/sheet-file.ts";
import { planFromSurvey } from "../../lib/surveys/convert.ts";
import { surveyFacts, tileFacts } from "../../lib/surveys/facts.ts";
import type { AnyResult } from "../../lib/surveys/result.ts";
import { bringSurvey, type Survey } from "../../lib/surveys/store.ts";
import { box, ele } from "./fixture.ts";

vi.mock("server-only", () => ({}));
const page = vi.hoisted(() => ({ surveys: [] as unknown[] }));
vi.mock("../../lib/auth/session.ts", () => ({
  requireMember: async () => ({ userId: "u", orgId: "o", role: "architect" }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({
  createServerSupabase: async () => database(page.surveys).db,
}));
vi.mock("../../lib/plans/mine.ts", () => ({ myPlans: async () => [] }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("../../app/(planos)/(menu)/levantamientos/actions.ts", () => ({ bring: vi.fn() }));

const fixture = createRequire(import.meta.url).resolve(
  "@arquiagent/scan-contract/fixtures/result-v2-l-kitchen.json",
);
const kitchen = (): SurveyResultV2 => JSON.parse(readFileSync(fixture, "utf8")) as SurveyResultV2;
const at = <T>(list: readonly T[], index: number): T => {
  const item = list[index];
  if (item === undefined) throw new Error(`falta ${index}`);
  return item;
};
const made = (result: AnyResult) => {
  const plan = planFromSurvey(result, "Cocina", "v1");
  if (!plan.ok) throw new Error(plan.message);
  return plan;
};
const camera = (mm: number, error_mm = 20) => ({ mm, estimada: { error_mm, referencia: "r1" } });
const laser = (mm: number) => ({ mm, con: "laser" as const });
const ID = "55555555-5555-4555-8555-555555555555";
const VERSION = "66666666-6666-4666-8666-666666666666";
const survey = (result: AnyResult): Survey => ({
  id: ID,
  name: "Cocina",
  projectName: null,
  measuredAt: "2026-12-21T10:00:00Z",
  latest: { id: VERSION, seq: 1, result, sent: true },
  plans: [],
});
/** Base de mentira con esas filas; anota las llamadas a `import_plan`. */
function database(rows: unknown[]) {
  const calls: string[] = [];
  const from = (table: string) => {
    const chain: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) =>
        Promise.resolve({ data: table === "survey" ? rows : [], error: null }).then(done),
    };
    for (const name of ["select", "eq", "is", "order", "limit", "overrideTypes"]) {
      chain[name] = () => chain;
    }
    return chain;
  };
  const rpc = async (name: string) => {
    calls.push(name);
    return { data: "plan", error: null };
  };
  const db = { schema: () => ({ from, rpc }) } as unknown as Parameters<typeof bringSurvey>[0];
  return { db, calls };
}
const row = (result: SurveyResultV2) => ({
  id: ID,
  name: "Cocina",
  project_name: null,
  created_at: "2026-12-21T10:00:00Z",
  survey_version: [
    { id: VERSION, seq: 1, schema_version: 2, result, measured_at: "2026-12-21T10:00:00Z" },
  ],
});

describe("la lámina avisa que las medidas son de cámara", () => {
  const titleOf = (result: AnyResult) =>
    (
      JSON.parse(
        sheetPayload("pdf", {
          doc: made(result).doc,
          company: "Techline",
          name: "Cocina",
          version: 1,
          createdAt: new Date("2026-12-21T15:00:00Z"),
        }),
      ) as { title: Record<string, unknown> }
    ).title;
  it("con una sola medida de cámara basta", () => {
    const notice = "Medidas aproximadas, tomadas con cámara: comprobar en obra";
    expect(titleOf(kitchen()).notice).toBe(notice);
    expect(titleOf({ ...ele(), altura: camera(2600) }).notice).toBe(notice);
  });
  it("una pieza sin cámara sale igual que antes, aunque tenga supuestos", () => {
    expect(titleOf(ele())).not.toHaveProperty("notice");
  });
});

describe("con la escala provisional no se pasa a plano", () => {
  const what =
    "Falta una medida real. Mida un muro o un mesón en Levanta y vuelva a enviar la pieza.";
  const provisional = () => {
    const result = kitchen();
    result.escala.provisional = true;
    return result;
  };
  it("lo impide el servidor, y no crea nada", async () => {
    const { db, calls } = database([row(provisional())]);
    const member = { userId: "u", orgId: "o", role: "architect" } as unknown as Member;
    await expect(bringSurvey(db, member, ID, VERSION)).rejects.toMatchObject({
      status: 422,
      message: what,
    });
    expect(calls).toEqual([]);
    const good = database([row(kitchen())]);
    expect(await bringSurvey(good.db, member, ID, VERSION)).toBe("plan");
  });
  it("la pantalla no ofrece el botón y dice qué hacer", async () => {
    const { default: SurveyPage } =
      await import("../../app/(planos)/(menu)/levantamientos/[id]/page.tsx");
    const render = async (result: SurveyResultV2) => {
      page.surveys = [row(result)];
      return renderToStaticMarkup(await SurveyPage({ params: Promise.resolve({ id: ID }) }));
    };
    expect(await render(kitchen())).toContain("Pasar a plano");
    const html = await render(provisional());
    expect(html).not.toContain("Pasar a plano");
    expect(html).toContain(what);
  });
});

describe("toda cota que depende de la cámara lleva ≈", () => {
  /** Las cotas que se escriben como firmes. */
  const firm = (result: AnyResult): number[] => {
    const facts = surveyFacts(survey(result));
    if (!facts?.plan.ok || !facts.drawing) throw new Error("sin plano");
    const { assumedDims } = planExtras(facts.plan.doc, facts.drawing);
    return facts.drawing.dims.flatMap((dim, i) =>
      assumedDims.has(i) ? [] : [Math.round(dim.value)],
    );
  };
  const door = (desde: number) => ({
    ...at(kitchen().vanos, 0),
    desde: camera(desde),
    ancho: camera(800),
  });

  it("también entre dos puertas del mismo muro", () => {
    expect(firm({ ...kitchen(), vanos: [door(600), door(3000)] })).toEqual([5000]);
  });
  it("también con la cocina girada 17°", () => {
    const result = kitchen();
    const turn = (17 * Math.PI) / 180;
    result.puntos = result.puntos.map(([x, y]) => [
      x * Math.cos(turn) - y * Math.sin(turn),
      x * Math.sin(turn) + y * Math.cos(turn),
    ]);
    result.equipos = [];
    expect(firm(result)).toEqual([5000]);
  });
  it("también si `desde` es de láser y el ancho de cámara", () => {
    const vano = { ...door(1000), desde: laser(1000) };
    expect(firm({ ...kitchen(), vanos: [vano] })).toEqual([5000]);
  });
  it("también el largo de dos muros en línea, si uno es de cámara", () => {
    const result: AnyResult = {
      ...box(4000, 3000),
      puntos: [
        [0, 0],
        [0, 3000],
        [1500, 3000],
        [4000, 3000],
        [4000, 0],
      ],
      muros: [laser(3000), laser(1500), camera(2500), laser(3000), laser(4000)],
    };
    expect(firm(result)).toEqual([3000]);
    result.muros[2] = laser(2500);
    expect(firm(result)).toContain(4000);
  });
  it("lo medido a mano sigue firme, y sin error de cámara nada cambia", () => {
    const vano = { ...door(1000), desde: laser(1000), ancho: laser(800) };
    expect(firm({ ...kitchen(), vanos: [vano] })).toEqual([1000, 800, 3200, 5000]);
    // Versión 1 con dos puertas aproximadas: la cota entre ellas sigue como estaba.
    const old = (desde: number) => ({ ...door(desde), desde: { mm: desde }, ancho: { mm: 800 } });
    expect(firm({ ...ele(), vanos: [old(600), old(3000)] })).toContain(1600);
  });
});

describe("un paso con antepecho de cámara", () => {
  const pass = (antepecho: AnyResult["vanos"][number]["antepecho"]): AnyResult => ({
    ...kitchen(),
    vanos: [{ ...at(kitchen().vanos, 0), tipo: "paso", alto: laser(1000), antepecho }],
  });
  it("no deja su altura de arriba como comprobada, y guarda el antepecho", () => {
    const { facts } = made(pass(camera(900))).doc;
    expect(facts["o1.head"]).toMatchObject({ sure: "assumed", error_mm: 22 });
    expect(facts["o1.sill"]).toMatchObject({ sure: "assumed", error_mm: 20 });
  });
  it("cuenta como una medida por comprobar y se ve en la lista", () => {
    const missing = (result: AnyResult) => surveyFacts(survey(result))?.missing ?? 0;
    expect(missing(pass(camera(900))) - missing(pass({ mm: 0 }))).toBe(1);
    const html = (result: AnyResult) => renderToStaticMarkup(createElement(Measures, { result }));
    expect(html(pass(camera(900)))).toContain("Antepecho");
    expect(html(pass({ mm: 0 }))).not.toContain("Antepecho");
  });
  it("sin antepecho de cámara queda como antes", () => {
    const { facts } = made(pass({ mm: 0 })).doc;
    expect(facts["o1.head"]).toMatchObject({ sure: "verified", error_mm: 2 });
    expect(facts["o1.sill"]).toBeUndefined();
  });
});

describe("muchos equipos encimados no traban nada", () => {
  const piled = (count: number): SurveyResultV2 => {
    const result = kitchen();
    const one = at(result.equipos, 0);
    result.equipos = Array.from({ length: count }, (_, i) => ({
      ...one,
      id: `q${i}`,
      nombre: `horno ${i + 1}`,
      x: 1000 + i * 3,
      y: 1200 + i * 2,
    }));
    return result;
  };
  const timed = <T>(run: () => T): [T, number] => {
    const start = performance.now();
    return [run(), performance.now() - start];
  };

  it("200 se ven en la lista y en el detalle en menos de un segundo", { timeout: 20_000 }, () => {
    const item = survey(piled(200));
    const [tile, tileMs] = timed(() =>
      renderToStaticMarkup(createElement(SurveyTile, { survey: item, now: new Date() })),
    );
    expect(tile).toContain("200 equipos");
    expect(tileMs).toBeLessThan(1000);
    const [html, detailMs] = timed(() => {
      const facts = surveyFacts(item);
      const result = item.latest?.result;
      if (!facts || !result) throw new Error("sin medidas");
      return renderToStaticMarkup(createElement(SurveyDrawing, { facts, result, name: "Cocina" }));
    });
    expect(detailMs).toBeLessThan(1000);
    // Los 200 están dibujados, sin nombre, y la persona sabe dónde leerlos.
    expect(html).not.toContain("horno");
    const facts = surveyFacts(item);
    expect(facts?.drawing?.equipment).toHaveLength(200);
    expect(facts?.plan.ok && facts.plan.check).toContain(
      "Son muchos equipos: el dibujo va sin sus nombres. Están en la lista de medidas.",
    );
  });

  it("la lista de choques se corta y dice cuántos faltan", () => {
    const { check } = made(piled(200));
    const overlap = check.find((text) => text.startsWith("Ocupan el mismo lugar"));
    expect(overlap).toMatch(/horno 100 y horno 101,.* y \d+ más\. Revíselo en el plano\.$/);
    expect(Math.max(...check.map((text) => text.length))).toBeLessThan(600);
  });

  it("pocos equipos conservan su nombre, y una campana sin nombre sigue segmentada", () => {
    expect(surveyFacts(survey(kitchen()))?.drawing?.equipment[0]?.label).toBe("¿horno?");
    const small = tileFacts(survey(kitchen()))?.drawing?.equipment;
    expect(small?.map((item) => item.label.trim())).toEqual(["", "", "", ""]);
    expect(small?.map((item) => item.overhead)).toEqual([false, false, false, true]);
  });
});

it("el espesor de un tabique sacado de un frente de cámara es un supuesto con su error", () => {
  const partition = (front: AnyResult["muros"][number]): AnyResult => ({
    ...box(4000, 3000),
    puntos: [
      [0, 0],
      [0, 3000],
      [2000, 3000],
      [2000, 2000],
      [2100, 2000],
      [2100, 3000],
      [4000, 3000],
      [4000, 0],
    ],
    muros: [
      laser(3000),
      laser(2000),
      laser(1000),
      front,
      laser(1000),
      laser(1900),
      laser(3000),
      laser(4000),
    ],
  });
  const { doc } = made(partition(camera(100, 16)));
  for (const id of ["w3", "w4", "w5"]) {
    // Cada cara lleva medio frente: también medio error.
    expect(doc.walls[id]?.thickness).toBe(50);
    expect(doc.facts[`${id}.thickness`], id).toMatchObject({ sure: "assumed", error_mm: 8 });
  }
  expect(made(partition({ mm: 100 })).doc.facts["w4.thickness"]).toBeUndefined();
});
