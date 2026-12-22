import { readPlan } from "@arquiagent/plan-contract";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../../lib/auth/session.ts";
import type { Db } from "../../lib/plans/store.ts";
import { bringSurvey, listSurveys } from "../../lib/surveys/store.ts";
import { surveyFacts } from "../../lib/surveys/facts.ts";
import { ele } from "./fixture.ts";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const SURVEY = "55555555-5555-4555-8555-555555555555";
const VERSION = "66666666-6666-4666-8666-666666666666";
const member: Member = {
  userId: "u",
  email: undefined,
  orgId: ORG,
  role: "architect",
  displayName: null,
};

const row = (more: object = {}) => ({
  id: SURVEY,
  name: "Cocina",
  project_name: "Casa Ñuñoa",
  created_at: "2026-12-20T10:00:00Z",
  survey_version: [
    {
      id: VERSION,
      seq: 2,
      schema_version: 1,
      result: ele() as unknown,
      measured_at: "2026-12-21T10:00:00Z",
    },
  ],
  ...more,
});

let answers: Record<string, { data: unknown; error: { code: string } | null }>;
let rpc: Array<{ data: unknown; error: { code: string } | null }>;
let calls: Array<[string, ...unknown[]]>;

/** Anota los filtros y contesta lo que diga la prueba. */
const db = {
  schema: (schema: string) => {
    calls.push(["schema", schema]);
    return {
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve(answers[table]).then(resolve),
        };
        for (const name of ["select", "eq", "is", "order", "limit", "overrideTypes"]) {
          chain[name] = (...args: unknown[]) => {
            calls.push([`${table}.${name}`, ...args]);
            return chain;
          };
        }
        return chain;
      },
      rpc: async (name: string, args: unknown) => {
        calls.push([name, args]);
        return rpc.shift();
      },
    };
  },
} as unknown as Db;

beforeEach(() => {
  calls = [];
  rpc = [{ data: "plan-nuevo", error: null }];
  answers = {
    survey: { data: [row()], error: null },
    plan_link: { data: [], error: null },
  };
});

describe("lista de levantamientos", () => {
  it("trae lo último de cada pieza, solo de la organización y sin las borradas", async () => {
    answers.plan_link = {
      data: [
        {
          project_id: "p1",
          survey_version_id: "v1",
          survey_version: { survey_id: SURVEY, seq: 1 },
        },
        {
          project_id: "p9",
          survey_version_id: "v9",
          survey_version: { survey_id: "otra", seq: 1 },
        },
      ],
      error: null,
    };
    const found = await listSurveys(db, ORG);
    if (found.state !== "ready") throw new Error("apagado");
    expect(found.surveys[0]).toMatchObject({
      name: "Cocina",
      projectName: "Casa Ñuñoa",
      measuredAt: "2026-12-21T10:00:00Z",
      latest: { id: VERSION, seq: 2, result: ele() },
      plans: [{ planId: "p1", versionId: "v1", seq: 1 }],
    });
    expect(calls).toContainEqual(["survey.eq", "org_id", ORG]);
    expect(calls).toContainEqual(["survey.is", "deleted_at", null]);
    expect(calls).toContainEqual(["plan_link.eq", "org_id", ORG]);
  });

  it("si la API no muestra el esquema lo dice, y una falla de verdad no se disfraza", async () => {
    answers.survey = { data: null, error: { code: "PGRST106" } };
    expect(await listSurveys(db, ORG)).toEqual({ state: "off" });
    answers.survey = { data: null, error: { code: "57014" } };
    await expect(listSurveys(db, ORG)).rejects.toMatchObject({ code: "DB_UNAVAILABLE" });
  });

  it("lo que no se entiende no bota la lista ni se adivina", async () => {
    const [version] = row().survey_version;
    answers.survey = {
      data: [
        row({ survey_version: [{ ...version, result: { puntos: [] } }] }),
        row({ survey_version: [{ ...version, schema_version: 2 }] }),
        row({ survey_version: [] }),
      ],
      error: null,
    };
    const found = await listSurveys(db, ORG);
    if (found.state !== "ready") throw new Error("apagado");
    expect(found.surveys.map((survey) => survey.latest?.result)).toEqual([null, null, undefined]);
    expect(found.surveys.map(surveyFacts)).toEqual([null, null, null]);
  });

  it("una fecha imposible del teléfono no bota la lista", async () => {
    const [version] = row().survey_version;
    answers.survey = {
      data: [row({ survey_version: [{ ...version, measured_at: "infinity" }] })],
      error: null,
    };
    const found = await listSurveys(db, ORG);
    expect(found).toMatchObject({ surveys: [{ measuredAt: "2026-12-20T10:00:00Z" }] });
  });

  it("cuenta lo que falta comprobar; el antepecho de una puerta no se mide", async () => {
    const found = await listSurveys(db, ORG);
    const survey = found.state === "ready" ? found.surveys[0] : undefined;
    if (!survey) throw new Error("sin pieza");
    // El muro 4 y el alto de la ventana.
    expect(surveyFacts(survey)).toMatchObject({
      missing: 2,
      text: "17,0 m² · 6 muros · 2 puertas y ventanas",
    });
  });
});

describe("pasar a plano", () => {
  const bring = (version = VERSION) => bringSurvey(db, member, SURVEY, version);

  it("manda un plano que se puede leer, con el nombre del proyecto y la pieza", async () => {
    expect(await bring()).toBe("plan-nuevo");
    const [, args] = calls.find(([name]) => name === "import_plan") as [string, any]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(args).toMatchObject({ p_survey_version: VERSION, p_name: "Casa Ñuñoa · Cocina" });
    expect(readPlan(args.p_doc).ok).toBe(true);
  });

  it("si llegaron medidas nuevas no pasa las que ya no se ven", async () => {
    await expect(bring(SURVEY)).rejects.toMatchObject({ code: "STALE" });
    expect(calls.some(([name]) => name === "import_plan")).toBe(false);
  });

  it("dos toques a la vez terminan en el mismo plano", async () => {
    rpc = [
      { data: null, error: { code: "23505" } },
      { data: "plan-del-otro", error: null },
    ];
    expect(await bring()).toBe("plan-del-otro");
  });

  it.each([
    ["42501", "FORBIDDEN"],
    ["23503", "NOT_FOUND"],
    ["08006", "DB_UNAVAILABLE"],
  ])("explica el error %s", async (code, expected) => {
    rpc = [{ data: null, error: { code } }];
    await expect(bring()).rejects.toMatchObject({ code: expected });
  });

  it("una pieza que no está, o sin medidas que se entiendan, no crea nada", async () => {
    answers.survey = { data: [], error: null };
    await expect(bring()).rejects.toMatchObject({ code: "NOT_FOUND" });
    const [version] = row().survey_version;
    answers.survey = {
      data: [row({ survey_version: [{ ...version, result: null }] })],
      error: null,
    };
    await expect(bring()).rejects.toMatchObject({ code: "UNREADABLE" });
    expect(calls.some(([name]) => name === "import_plan")).toBe(false);
  });
});
