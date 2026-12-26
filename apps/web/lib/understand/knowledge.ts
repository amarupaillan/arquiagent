import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Command, Correction } from "@arquiagent/plan-contract";

import { plain } from "./quantities.ts";
import type { PieceType } from "./types.ts";

export const SKILLS = [
  "corregir-plano",
  "asistente",
  "leer-croquis",
  "cocina-industrial",
  "cielos-y-cenefas",
  "maqueta",
  "componentes",
  "leer-plano-oficio",
  "leer-plano-dibujo",
  "leer-plano-capas",
  "leer-plano-estructura",
  "leer-plano-equipos",
  "leer-plano-autoservicio",
  "leer-plano-mobiliario",
  "leer-plano-instalaciones",
  "leer-plano-glosario",
  "equipos-de-cocina",
  "equipos-familias",
  "equipos-instalacion",
  "instalaciones",
  "instalaciones-agua-y-desague",
  "instalaciones-gas",
  "instalaciones-electricidad",
  "instalaciones-aire-y-frio",
  "instalaciones-incendio",
  "foto-final",
  "leer-corte",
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

/** Las del tema que nombra, en el orden en que se eligen. "Ventilación" también es la del gas. */
const SERVICE_TOPICS: readonly (readonly [SkillName, RegExp])[] = [
  [
    "instalaciones-gas",
    /\bgas\b|\bglp\b|\blicuado|\bcilindro|\bbalon(?:es)?\b|\bquemador|\bcelosia/,
  ],
  [
    "instalaciones-agua-y-desague",
    /\bagua|\bdesague|\bdescarga|\bcanaleta|\bpileta|\brejilla|\bsifon|\bgrasa|\bdesgrasador|\balcantarillad|\bcamara de inspeccion/,
  ],
  [
    "instalaciones-electricidad",
    /\benchuf|\belectric|\bcorriente|\btablero|\btrifasic|\bmonofasic|\binterruptor|\bempalme/,
  ],
  [
    "instalaciones-aire-y-frio",
    /\bcampana|\bextrac|\binyecc|\bventilaci|\bducto|\bcamara de frio|\bfrigorific|\bcondensador|\bevaporador/,
  ],
  [
    "instalaciones-incendio",
    /\bincendio|\bextintor|\bred humeda|\brociador|\bemergencia|\bmanguera/,
  ],
];

/** La general y a lo más dos temas: con tres se pasa del largo permitido. */
export function pickServiceSkills(said = ""): SkillName[] {
  const text = plain(said);
  const topics = SERVICE_TOPICS.filter(([, words]) => words.test(text)).map(([name]) => name);
  return ["instalaciones", ...topics.slice(0, 2)];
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
