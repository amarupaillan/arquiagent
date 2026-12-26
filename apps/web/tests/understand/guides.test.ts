import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { EXPERTS } from "../../lib/understand/experts.ts";
import {
  type AiCall,
  type GuideQuery,
  GUIDE_LETTERS,
  GUIDES,
  guidesFor,
  systemFor,
} from "../../lib/understand/guides.ts";
import { SKILLS } from "../../lib/understand/knowledge.ts";

const WEB = resolve(import.meta.dirname, "../..");
const ROOT = resolve(WEB, "../../knowledge");
const CALLS = Object.keys(GUIDES) as AiCall[];

/** El lápiz antiguo: ninguna pantalla lo llama. */
const PAUSED = ["lib/interpret/pipeline.ts"];

const QUERIES: GuideQuery[] = [
  {},
  { said: "ponle un desagüe" },
  { photo: true, said: "la cenefa baja 30" },
  { surface: "plan", said: "la cenefa a 40" },
  { surface: "scene", said: "el cielo a 2,40" },
  { written: ["K23", "K.- COCINA CALIENTE", "TABLERO"] },
  { written: ["SALAD BAR", "COMEDOR"] },
  { written: ["SUBE", "K1", "K2"] },
  { layers: true },
  { surface: "plan", said: "la freidora lleva gas o enchufe" },
  { surface: "plan", said: "la campana y la canaleta" },
  { surface: "plan", said: "ese extintor" },
  { surface: "plan", said: "gas, agua, enchufe, campana y extintor" },
];

function sources(folder: string): string[] {
  return readdirSync(join(WEB, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => relative(WEB, join(entry.parentPath, entry.name)));
}
const code = (file: string): string => readFileSync(join(WEB, file), "utf8");

describe("mapa de guías", () => {
  it("toda llamada a la IA está en el mapa", () => {
    // `toolName` es obligatorio en cada pedido, así que delata a quien pregunta.
    const asking = ["lib", "app", "components"]
      .flatMap(sources)
      .filter((file) => /\btoolName\b/.test(code(file)));
    const mapped = CALLS.flatMap((call) => {
      const { file } = GUIDES[call];
      return file === null ? [] : [`lib/${file}`];
    });
    expect(asking.sort()).toEqual([...mapped, ...PAUSED].sort());
  });

  it.each(CALLS.filter((call) => GUIDES[call].file !== null))(
    "%s arma su instrucción con el mapa",
    (call) => {
      const text = code(`lib/${GUIDES[call].file}`);
      // La orden corta recibe los textos ya elegidos por `order.ts`.
      if (call === "command") {
        expect(text).toContain('withGuides(generalFor("command", COMMAND_SYSTEM)');
        expect(code("lib/understand/order.ts")).toContain('guidesFor("command"');
      } else {
        expect(text).toContain(`systemFor("${call}"`);
      }
      expect(text, "una instrucción general sale sin pasar por el mapa").not.toMatch(
        /\bsystem: [A-Z_]+\b/,
      );
      expect(text.match(/\btoolName\b/g)).toHaveLength(1);
    },
  );

  it("ninguna guía escrita queda sin destino", () => {
    const written = readdirSync(ROOT, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(written.sort()).toEqual([...SKILLS].sort());
    const used = new Set(
      CALLS.flatMap((call) => QUERIES.flatMap((query) => guidesFor(call, query, { trial: true }))),
    );
    // Del glosario van solo las líneas que hacen falta: lo lee `glossary.ts`.
    expect([...used, "leer-plano-glosario"].sort()).toEqual([...SKILLS].sort());
  });

  it("hoy solo la orden corta recibe guías", () => {
    for (const call of CALLS.filter((name) => name !== "command")) {
      for (const query of QUERIES) expect(guidesFor(call, query)).toEqual([]);
    }
    expect(guidesFor("command", { surface: "plan", said: "córrela 50" })).toEqual([
      "corregir-plano",
    ]);
    expect(guidesFor("command", { surface: "render" })).toEqual([]);
  });

  it("un desagüe en una pieza trae la guía de ese tema, y una rejilla de repisa no", () => {
    const asked = (said: string) => guidesFor("component", { said }, { trial: true });
    expect(asked("ponle un desagüe")).toEqual(["componentes", "instalaciones-agua-y-desague"]);
    expect(asked("la repisa de rejilla")).toEqual(["componentes"]);
  });

  it("las que faltan medir solo salen si se piden", async () => {
    const query = { photo: true, said: "una cocina" };
    expect(await systemFor("sketch", "GENERAL", query, { root: ROOT })).toBe("GENERAL");
    const tried = await systemFor("sketch", "GENERAL", query, { root: ROOT, trial: true });
    expect(tried.startsWith(`${EXPERTS.sketch}\n\nGENERAL\n\n# Leer un croquis`)).toBe(true);
    expect(tried).toContain("# Cocina industrial en Chile");
    expect(guidesFor("sketch", { said: "córrela 50" }, { trial: true })).toEqual([
      "corregir-plano",
      "asistente",
    ]);
  });

  it("las guías de una llamada no pasan de su tope", async () => {
    for (const call of CALLS) {
      for (const query of QUERIES) {
        const options = { root: ROOT, trial: true, expert: false };
        const text = await systemFor(call, "", query, options);
        expect(text.length).toBeLessThanOrEqual(GUIDE_LETTERS(call));
      }
    }
  });
});

/** La de recortes ya parte con el suyo. Las otras dos todavía no existen. */
const NO_ROLE: AiCall[] = ["plan_crops", "section", "services", "photo_review"];

describe("oficio de cada llamada", () => {
  afterEach(() => vi.unstubAllEnvs());
  const query = { said: "córrela 50" };

  it("apagado, la instrucción es la de siempre", async () => {
    vi.stubEnv("AI_EXPERTS", "");
    for (const call of CALLS) {
      const text = await systemFor(call, "GENERAL", {}, { root: ROOT });
      expect(text.startsWith("GENERAL"), call).toBe(true);
      expect(text).not.toContain("# Tu oficio");
    }
  });

  it("se enciende por llamada, con las guías que se midieron con él", async () => {
    vi.stubEnv("AI_EXPERTS", "finish, command");
    const finish = await systemFor("finish", "GENERAL", query, { root: ROOT });
    expect(finish.startsWith(`${EXPERTS.finish}\n\nGENERAL\n\n`)).toBe(true);
    expect(finish).toContain("# Cómo habla el arquitecto");
    expect(guidesFor("command", { surface: "plan", ...query })).toContain("asistente");
    expect(await systemFor("component", "GENERAL", query, { root: ROOT })).toBe("GENERAL");
    vi.stubEnv("AI_EXPERTS", "todas");
    expect(await systemFor("sketch_check", "GENERAL")).toContain("# Tu oficio");
  });

  it("se puede medir solo el oficio o solo las guías", async () => {
    const role = await systemFor("finish", "G", query, { root: ROOT, trial: false, expert: true });
    expect(role).toBe(`${EXPERTS.finish}\n\nG`);
    const guide = await systemFor("finish", "G", query, { root: ROOT, trial: true, expert: false });
    expect(guide.startsWith("G\n\n# La maqueta")).toBe(true);
  });

  it("todas las llamadas tienen el suyo, salvo la que trae el propio", () => {
    expect(CALLS.filter((call) => EXPERTS[call] === null)).toEqual(NO_ROLE);
    for (const text of Object.values(EXPERTS)) expect((text ?? "").length).toBeLessThan(2_900);
  });
});
