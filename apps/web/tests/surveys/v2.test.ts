import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { readPlan } from "@arquiagent/plan-contract";
import { planDrawing } from "@arquiagent/plan-core";
import type { SurveyResultV2 } from "@arquiagent/scan-contract";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { planExtras } from "../../components/plan/extras.ts";
import { planFromSurvey } from "../../lib/surveys/convert.ts";
import { surveyFacts } from "../../lib/surveys/facts.ts";
import { readResult } from "../../lib/surveys/result.ts";
import { listSurveys, type Survey } from "../../lib/surveys/store.ts";
import { measureText, scaleText } from "../../lib/surveys/words.ts";
import { ele } from "./fixture.ts";

vi.mock("server-only", () => ({}));
const page = vi.hoisted(() => ({ surveys: [] as unknown[] }));
vi.mock("../../lib/auth/session.ts", () => ({
  requireMember: async () => ({ userId: "u", orgId: "o", role: "architect" }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({ createServerSupabase: async () => ({}) }));
vi.mock("../../lib/plans/mine.ts", () => ({ myPlans: async () => [] }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("no está");
  },
}));
vi.mock("../../app/(planos)/(menu)/levantamientos/actions.ts", () => ({ bring: vi.fn() }));

const fixture = createRequire(import.meta.url).resolve(
  "@arquiagent/scan-contract/fixtures/result-v2-l-kitchen.json",
);
/** La cocina en L de `scan-contract`: muros de cámara, uno con láser, cuatro equipos. */
const kitchen = (): SurveyResultV2 => JSON.parse(readFileSync(fixture, "utf8")) as SurveyResultV2;
const at = <T>(list: readonly T[], index: number): T => {
  const item = list[index];
  if (item === undefined) throw new Error(`falta ${index}`);
  return item;
};
const made = (result: SurveyResultV2) => {
  const plan = planFromSurvey(result, "Cocina", "v1");
  if (!plan.ok) throw new Error(plan.message);
  return plan;
};
const ID = "55555555-5555-4555-8555-555555555555";
const survey = (result: SurveyResultV2): Survey => ({
  id: ID,
  name: "Cocina",
  projectName: null,
  measuredAt: "2026-12-21T10:00:00Z",
  latest: { id: "v1", seq: 1, result, sent: true },
  plans: [],
});

describe("qué versión se lee", () => {
  it("la 2 se lee con su formato y la 1 con el suyo", () => {
    expect(readResult(kitchen(), 2)).toEqual(kitchen());
    expect(readResult(ele(), 1)).toEqual(ele());
    expect(readResult(ele(), 2)).toBeNull();
  });
  it.each([0, 3, 99])("la %i no se adivina", (version) => {
    expect(readResult(kitchen(), version)).toBeNull();
    expect(readResult(ele(), version)).toBeNull();
  });
  it("la lista usa la versión que dice la base", async () => {
    const row = (schema_version: number, result: unknown) => ({
      id: ID,
      name: "Cocina",
      project_name: null,
      created_at: "2026-12-21T10:00:00Z",
      survey_version: [
        { id: "v", seq: 1, schema_version, result, measured_at: "2026-12-21T10:00:00Z" },
      ],
    });
    const data = [row(2, kitchen()), row(3, kitchen()), row(1, ele())];
    const from = (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (value: unknown) => unknown) =>
          Promise.resolve({ data: table === "survey" ? data : [], error: null }).then(done),
      };
      for (const name of ["select", "eq", "is", "order", "limit", "overrideTypes"]) {
        chain[name] = () => chain;
      }
      return chain;
    };
    const db = { schema: () => ({ from }) } as unknown as Parameters<typeof listSurveys>[0];
    const found = await listSurveys(db, "o");
    if (found.state !== "ready") throw new Error("apagado");
    expect(found.surveys.map(({ latest }) => latest?.result)).toEqual([kitchen(), null, ele()]);
  });
  it.each<[string, (r: SurveyResultV2) => void]>([
    ["las esquinas al revés", (r) => void r.puntos.reverse()],
    [
      "muros que se cruzan",
      (r) => {
        [r.puntos[1], r.puntos[2]] = [at(r.puntos, 2), at(r.puntos, 1)];
      },
    ],
    [
      "una medida de cámara con instrumento",
      (r) => Object.assign(at(r.muros, 0), { con: "laser" }),
    ],
    ["un equipo sin tamaño", (r) => Object.assign(at(r.equipos, 0), { ancho: undefined })],
  ])("rechaza %s", (_name, change) => {
    const result = kitchen();
    change(result);
    expect(readResult(result, 2)).toBeNull();
  });
});

describe("una medida de cámara nunca queda como comprobada", () => {
  it("en el plano es supuesta y conserva su error; la de láser sí es comprobada", () => {
    const { facts } = made(kitchen()).doc;
    const camera = { source: "survey", sure: "assumed", error_mm: 20, ref: "levanta:v1" };
    for (const key of [
      "w1.length",
      "level.ceiling_h",
      "o1.offset",
      "o1.width",
      "o1.head",
      "o2.sill",
      "e1.footprint.w",
      "e1.footprint.d",
      "e1.height",
      "e1.base_z",
    ]) {
      expect(facts[key], key).toEqual(camera);
    }
    const sure = Object.keys(facts).filter((key) => facts[key]?.sure !== "assumed");
    expect(sure).toEqual(["w6.length"]);
    expect(facts["w6.length"]).toMatchObject({ sure: "verified", error_mm: 2 });
  });

  it("la altura de arriba de una ventana junta los errores de sus dos medidas", () => {
    const result = kitchen();
    const head = () => made(result).doc.facts["o2.head"];
    expect(head()).toMatchObject({ sure: "assumed", error_mm: 40 });
    const ventana = at(result.vanos, 1);
    ventana.alto = { mm: 1000, con: "laser" };
    expect(head()).toMatchObject({ sure: "assumed", error_mm: 22 });
    ventana.antepecho = { mm: 1050 };
    expect(head()).toEqual({ source: "survey", sure: "assumed", ref: "levanta:v1" });
  });

  it("un error de más de un metro no se achica para que quepa en el plano", () => {
    const result = kitchen();
    at(result.muros, 0).estimada = { error_mm: 1500, referencia: "r1" };
    const { doc } = made(result);
    expect(doc.facts["w1.length"]).toEqual({
      source: "survey",
      sure: "assumed",
      ref: "levanta:v1",
    });
    expect(measureText(at(result.muros, 0))).toBe("≈ 4,00 m ± 1,50 m");
  });

  it("se escribe con ≈ y su error, sin más decimales de los que se saben", () => {
    const camera = (mm: number, error_mm: number) =>
      measureText({ mm, estimada: { error_mm, referencia: null } });
    expect(camera(5023.4, 30)).toBe("≈ 5,02 m ± 3 cm");
    expect(camera(903, 4)).toBe("≈ 0,903 m ± 4 mm");
    expect(camera(903, 0.2)).toBe("≈ 0,903 m ± 1 mm");
    expect(measureText({ mm: 5020, con: "laser" })).toBe("5,02 m");
    expect(measureText({ mm: 5020 })).toBe("≈ 5,02 m");
    expect(measureText(null)).toBe("Sin medir");
  });

  it("en el dibujo, las cotas de los muros de cámara llevan ≈", () => {
    const facts = surveyFacts(survey(kitchen()));
    if (!facts?.plan.ok || !facts.drawing) throw new Error("sin plano");
    const { assumedDims } = planExtras(facts.plan.doc, facts.drawing);
    const plain = facts.drawing.dims.filter((_, index) => !assumedDims.has(index));
    expect(plain.map((dim) => Math.round(dim.value))).toEqual([5000]);
  });

  it("todo lo estimado cuenta como falta por comprobar, también los equipos", () => {
    const result = kitchen();
    const missing = () => surveyFacts(survey(result))?.missing;
    // 5 muros, cielo, 3 de la puerta, 4 de la ventana, 4 por equipo y 1 por instalación.
    expect(missing()).toBe(5 + 1 + 3 + 4 + 16 + 2);
    result.espesor = { mm: 150, estimada: { error_mm: 20, referencia: "r1" } };
    expect(missing()).toBe(32);
  });
});

describe("los equipos pasan al plano", () => {
  it("con sus cuatro esquinas donde estaban, aunque la y se invierta", () => {
    const result = kitchen();
    // Un giro que no es recto: con 0, 90 y 180 un signo cambiado no se nota.
    Object.assign(at(result.equipos, 1), { x: 2600, y: 1200, giro: 150 });
    const drawn = planDrawing(made(result).doc).equipment;
    result.equipos.forEach(({ x, y, giro, ancho, fondo }, index) => {
      const turn = (giro * Math.PI) / 180;
      const [w, d] = [ancho.mm / 2, fondo.mm / 2];
      // Con la y hacia arriba el frente parte mirando a -y: primero las dos de atrás.
      const corners = [
        [-w, d],
        [w, d],
        [w, -d],
        [-w, -d],
      ].map(([u = 0, v = 0]) => ({
        x: x + u * Math.cos(turn) - v * Math.sin(turn),
        y: -(y + u * Math.sin(turn) + v * Math.cos(turn)),
      }));
      at(drawn, index).polygon.forEach((corner, i) => {
        expect(corner.x).toBeCloseTo(at(corners, i).x, 6);
        expect(corner.y).toBeCloseTo(at(corners, i).y, 6);
      });
    });
  });

  it("como existentes y con su altura; el plano se puede volver a leer", () => {
    const { doc, check } = made(kitchen());
    expect(readPlan(doc).ok).toBe(true);
    expect(doc.equipment.e4).toMatchObject({
      label: "campana",
      state: "existing",
      height: 500,
      base_z: 2000,
      provisional: true,
    });
    expect(Object.keys(doc.equipment)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(check).toHaveLength(1);
  });

  it("uno sin confirmar es un supuesto aunque alguien lo haya medido, y se avisa", () => {
    const result = kitchen();
    for (const item of result.equipos) {
      for (const field of ["ancho", "fondo", "alto", "base"] as const) {
        item[field] = { mm: item[field].mm, con: "laser" };
      }
    }
    const { doc, check } = made(result);
    expect(doc.facts["e1.label"]).toMatchObject({ sure: "assumed" });
    expect(doc.facts["e2.label"]).toBeUndefined();
    expect(doc.facts["e1.height"]).toMatchObject({ sure: "verified" });
    expect(check[0]).toBe(
      "Nadie ha confirmado estos equipos y pasan al plano como supuestos: horno, cocina, campana.",
    );
  });

  it("la marca y el modelo van en el nombre; el producto, solo si alguien lo confirmó", () => {
    const result = kitchen();
    const more = { marca: "Rational", modelo: "iCombi", producto: ID };
    Object.assign(at(result.equipos, 0), more);
    Object.assign(at(result.equipos, 1), more);
    const { e1, e2 } = made(result).doc.equipment;
    expect(e1).toMatchObject({ label: "horno Rational iCombi", provisional: true });
    expect(e1?.catalog_id).toBeUndefined();
    expect(e2).toMatchObject({ catalog_id: ID, provisional: false });
  });

  it("lo que no cabe se dice: muy grande, fuera de la pieza, sin alto", () => {
    const result = kitchen();
    at(result.equipos, 0).ancho = { mm: 9000 };
    // En la esquina que le falta a la L.
    Object.assign(at(result.equipos, 1), { x: 4500, y: 3500 });
    at(result.equipos, 2).alto = { mm: 0 };
    const { doc, left } = made(result);
    expect(Object.keys(doc.equipment)).toEqual(["e3", "e4"]);
    expect(doc.equipment.e3?.height).toBeUndefined();
    expect(doc.facts["e3.height"]).toBeUndefined();
    expect(left.slice(0, 3)).toEqual([
      "Horno: su tamaño es imposible y quedó fuera del plano.",
      "Mesón: está fuera de los muros y quedó fuera del plano.",
      "Cocina: su alto es imposible y quedó sin alto.",
    ]);
  });

  it("avisa lo que choca, y lo deja donde se midió", () => {
    const result = kitchen();
    at(result.equipos, 0).x = 300;
    at(result.equipos, 3).base = { mm: 2500, con: "laser" };
    Object.assign(at(result.equipos, 1), { x: 1500, y: 3000 });
    const { doc, check } = made(result);
    expect(doc.equipment.e1?.position).toEqual({ x: 300, y: -2000 });
    expect(check).toEqual(
      expect.arrayContaining([
        "Se meten en un muro: horno (muro 1). Revíselo en el plano.",
        "Pasan el cielo: campana. Revíselo en el plano.",
        "Ocupan el mismo lugar: mesón y cocina. Revíselo en el plano.",
      ]),
    );
  });
});

it("cada instalación sale en la lista de lo que quedó fuera", () => {
  const result = kitchen();
  Object.assign(at(result.instalaciones, 0), { nota: "llave de paso", confirmado: true });
  expect(made(result).left).toEqual([
    "El plano todavía no dibuja instalaciones. Gas en el muro 2, a ≈ 0,60 m ± 2 cm del piso: llave de paso.",
    "El plano todavía no dibuja instalaciones. Desagüe en el piso o el cielo, a ≈ 0,00 m del piso, sin confirmar.",
  ]);
});

describe("de dónde sale la escala", () => {
  const reference = (
    tipo: SurveyResultV2["escala"]["referencias"][number]["tipo"],
    nombre: string,
    mm: number,
  ) => ({ id: nombre.replace(/\W/g, ""), tipo, nombre, mm, error_mm: 3 });

  it("nombra lo que la da; un tamaño típico y el cielo no cuentan si hay algo real", () => {
    const horno = reference("spec_sheet", "el horno", 900);
    const others = [reference("typical", "la puerta", 800), reference("ceiling", "el cielo", 2400)];
    expect(scaleText({ provisional: false, referencias: [horno, ...others] })).toBe(
      "Escala: el horno, 900 mm",
    );
    expect(scaleText({ provisional: true, referencias: others })).toBe(
      "Escala: la puerta, 800 mm (tamaño típico)",
    );
    expect(scaleText({ provisional: true, referencias: [] })).toBe("Escala: sin referencia");
  });
});

describe("la página del levantamiento", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("../../lib/surveys/store.ts", () => ({
      listSurveys: async () => ({ state: "ready", surveys: page.surveys }),
    }));
  });
  const render = async (result: SurveyResultV2): Promise<string> => {
    page.surveys = [survey(result)];
    const { default: SurveyPage } =
      await import("../../app/(planos)/(menu)/levantamientos/[id]/page.tsx");
    const html = renderToStaticMarkup(await SurveyPage({ params: Promise.resolve({ id: ID }) }));
    return html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  };

  it("dice la escala, el error de cada medida y qué equipo nadie confirmó", async () => {
    const text = await render(kitchen());
    expect(text).toContain("Escala: el muro de la puerta, 5000 mm");
    expect(text).toContain("Muro 1|≈ 4,00 m ± 2 cm");
    expect(text).toContain("Muro 6|5,00 m| · láser");
    expect(text).toContain("Horno|Sin confirmar");
    expect(text).toContain("Mesón|Ancho");
    // En el dibujo también: el nombre entre signos de pregunta.
    expect(text).toContain("¿horno?");
    expect(text).not.toContain("¿mesón?");
    expect(text).toContain("El plano todavía no dibuja instalaciones. Gas");
    expect(text).not.toContain("Escala provisional");
  });

  it("si la escala es provisional lo avisa arriba, antes que cualquier medida", async () => {
    const result = kitchen();
    result.escala.provisional = true;
    const text = await render(result);
    expect(text).toContain("Escala provisional");
    expect(text.indexOf("Escala provisional")).toBeLessThan(text.indexOf("4,00"));
  });
});

it("la demostración trae una pieza de la versión 2 que pasa entera al plano", async () => {
  const { demoLevanta } = await import("../../lib/demo/levanta.ts");
  const { data } = await demoLevanta({ read: () => ({ project: [] }) } as never).from("survey");
  const versions = (
    data as Array<{ survey_version: Array<{ schema_version: number; result: unknown }> }>
  ).flatMap((row) => row.survey_version);
  const second = versions.filter((version) => version.schema_version === 2);
  expect(second).toHaveLength(1);
  const result = readResult(at(second, 0).result, 2);
  const plan = result && planFromSurvey(result, "Cocina", "v1");
  if (!plan?.ok) throw new Error("no pasa");
  expect(Object.keys(plan.doc.equipment)).toHaveLength(3);
  expect(Object.keys(plan.doc.openings)).toHaveLength(2);
  expect(plan.check).toHaveLength(1);
});
