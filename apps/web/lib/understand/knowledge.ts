import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Command, Correction } from "@arquiagent/plan-contract";

import { plain } from "./quantities.ts";
import type { PieceType } from "./types.ts";

/** Las que escribe otro chat ya están aquí, aunque su carpeta no haya llegado. */
export const SKILLS = [
  "asistente",
  "equipos-de-cocina",
  "leer-plano-oficio",
  "leer-plano-dibujo",
  "leer-plano-capas",
  "leer-plano-estructura",
  "leer-plano-equipos",
  "leer-plano-autoservicio",
  "leer-plano-mobiliario",
  "leer-plano-instalaciones",
  "instalaciones",
  "foto-final",
  "corregir-plano",
  "leer-croquis",
  "cocina-industrial",
  "cielos-y-cenefas",
  "maqueta",
  "componentes",
] as const;
export type SkillName = (typeof SKILLS)[number];

export interface SkillQuery {
  surface: Correction["surface"];
  said?: string;
  /** Tipos de las piezas seleccionadas. */
  types?: readonly PieceType[];
  /** Verbo, si ya se conoce. */
  verb?: Command["verb"];
}

const CORRECTIONS: ReadonlySet<Correction["surface"]> = new Set(["plan", "section", "scene"]);

/** Qué guías de `knowledge/` acompañan a este pedido. Lo decide el código: siempre las mismas. */
export function pickSkills({ surface, said = "", types = [], verb }: SkillQuery): SkillName[] {
  const names: SkillName[] = [];
  if (CORRECTIONS.has(surface)) names.push("corregir-plano");
  if (surface === "sketch") names.push("leer-croquis", "cocina-industrial");
  const aboveHead =
    types.includes("soffit") ||
    types.includes("ceiling") ||
    verb === "set_edge" ||
    verb === "set_ceiling" ||
    /\bcenefa|\bcielo|\bboveda|\bchaflan|\bcanto\b/.test(plain(said));
  if (aboveHead && (surface === "sketch" || CORRECTIONS.has(surface))) {
    names.push("cielos-y-cenefas");
  }
  return names;
}

export interface Skill {
  name: string;
  description: string;
  surface: string[];
  reviewedOn: string;
  body: string;
}

const FRONT = /^---\n([\s\S]*?)\n---\n+([\s\S]*)$/;

export function parseSkill(text: string): Skill | null {
  const match = FRONT.exec(text);
  if (!match) return null;
  const fields = new Map(
    (match[1] ?? "").split("\n").map((line) => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
    }),
  );
  const name = fields.get("name");
  const description = fields.get("description");
  const surface = fields.get("surface");
  const reviewedOn = fields.get("reviewed_on");
  if (!name || !description || !surface || !reviewedOn) return null;
  return {
    name,
    description,
    surface: surface.replace(/^\[|\]$/g, "").split(/,\s*/),
    reviewedOn,
    body: (match[2] ?? "").trim(),
  };
}

const cache = new Map<string, Promise<string | null>>();

/** Textos de las guías, sin su encabezado. Una que falta se avisa y se sigue sin ella. */
export async function loadSkills(
  names: readonly SkillName[],
  root = resolve(process.cwd(), "../../knowledge"),
): Promise<string[]> {
  const texts = await Promise.all(
    names.map((name) => {
      const file = join(root, name, "SKILL.md");
      const found =
        cache.get(file) ??
        readFile(file, "utf8").then(
          (text) => parseSkill(text)?.body ?? null,
          () => null,
        );
      if (!cache.has(file)) {
        // Una vez basta: la misma llamada se repite cientos de veces.
        void found.then((body) => {
          if (body === null) console.error(JSON.stringify({ event: "skill_missing", name }));
        });
      }
      cache.set(file, found);
      return found;
    }),
  );
  return texts.filter((text) => text !== null);
}
