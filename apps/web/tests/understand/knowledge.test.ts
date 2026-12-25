import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  loadSkills,
  parseSkill,
  pickServiceSkills,
  pickSkills,
  SKILLS,
} from "../../lib/understand/knowledge.ts";

const ROOT = resolve(import.meta.dirname, "../../../../knowledge");
const read = (name: string): string => readFileSync(resolve(ROOT, name, "SKILL.md"), "utf8");

describe("guías", () => {
  it.each(SKILLS)("%s: encabezado completo, corta y en el índice", (name) => {
    const text = read(name);
    const skill = parseSkill(text);
    expect(skill?.name).toBe(name);
    expect(skill?.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(text.split("\n").length).toBeLessThanOrEqual(150);
    expect(text).toMatch(/por confirmar con el arquitecto/i);
    expect(readFileSync(resolve(ROOT, "INDEX.md"), "utf8")).toContain(`${name}/SKILL.md`);
  });

  it("se eligen por superficie, pieza y palabras", () => {
    expect(pickSkills({ surface: "plan", said: "córrela 50" })).toEqual(["corregir-plano"]);
    expect(pickSkills({ surface: "plan", said: "bájala 5", types: ["soffit"] })).toEqual([
      "corregir-plano",
      "cielos-y-cenefas",
    ]);
    expect(pickSkills({ surface: "scene", said: "el cielo a 2,40" })).toContain("cielos-y-cenefas");
    expect(pickSkills({ surface: "plan", verb: "set_edge" })).toContain("cielos-y-cenefas");
    expect(pickSkills({ surface: "sketch" })).toEqual(["leer-croquis", "cocina-industrial"]);
    expect(pickSkills({ surface: "render" })).toEqual([]);
  });

  it("las de instalaciones se eligen por el tema que nombra", () => {
    expect(pickServiceSkills("¿qué necesita la marmita?")).toEqual(["instalaciones"]);
    expect(pickServiceSkills("el Desagüe del lavafondos")).toEqual([
      "instalaciones",
      "instalaciones-agua-y-desague",
    ]);
    expect(pickServiceSkills("la ventilación del gas")).toEqual([
      "instalaciones",
      "instalaciones-gas",
      "instalaciones-aire-y-frio",
    ]);
    expect(pickServiceSkills("gas, agua, enchufe, campana y extintor")).toHaveLength(3);
  });

  it("cada guía elegida declara esa superficie", () => {
    for (const surface of ["sketch", "plan", "section", "scene"] as const) {
      for (const name of pickSkills({ surface, said: "cenefa" })) {
        expect(parseSkill(read(name))?.surface).toContain(surface);
      }
    }
  });

  it("carga el texto sin encabezado; si falta, avisa y sigue", async () => {
    const [text] = await loadSkills(["corregir-plano"], ROOT);
    expect(text?.startsWith("# Corregir el plano")).toBe(true);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await loadSkills(["corregir-plano"], "/no/existe")).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("skill_missing"));
    log.mockRestore();
  });
});
