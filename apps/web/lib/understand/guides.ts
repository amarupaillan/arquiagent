import { EXPERTS, expertsOn } from "./experts.ts";
import { loadSkills, pickSkills, type SkillName, type SkillQuery } from "./knowledge.ts";
import { plain } from "./quantities.ts";

/**
 * Qué guías de `knowledge/` recibe cada llamada a la IA. Toda llamada está aquí, también la que no
 * recibe ninguna: `tests/understand/guides.test.ts` falla si aparece una que no está.
 *
 * Una guía nueva entra en `trial`. Pasa a `now` cuando la medición muestra que mejora la llamada
 * (`docs/partes/expertos.md`, "Cómo se mide que una guía sirve").
 */
export type AiCall =
  | "sketch"
  | "sketch_check"
  | "command"
  | "component"
  | "finish"
  | "library_photo"
  | "import_names"
  | "import_code_list"
  | "plan_crops";

export type GuideQuery = Partial<SkillQuery> & {
  /** El pedido lleva una foto. */
  photo?: boolean;
};

export interface CallGuides {
  /** Archivo que hace la llamada, desde `lib/`. null: todavía no existe. */
  file: string | null;
  /** Las que recibe hoy. */
  now?: (query: GuideQuery) => SkillName[];
  /**
   * Sin medir: solo salen en las mediciones de `evals/` o con `AI_EXPERTS`. Puede nombrar una que otro
   * chat todavía no sube: mientras no llegue, se sigue sin ella.
   */
  trial?: (query: GuideQuery) => SkillName[];
  /** Las que le faltan, o por qué no lleva. */
  why: string;
}

const correcting = ({ surface = "plan", ...rest }: GuideQuery): SkillName[] =>
  pickSkills({ surface, ...rest });

export const GUIDES: Readonly<Record<AiCall, CallGuides>> = {
  sketch: {
    file: "sketch/read.ts",
    trial: (query) =>
      query.photo
        ? pickSkills({ ...query, surface: "sketch" })
        : [...correcting(query), "asistente"],
    why: "Se mide con evals/medir.ts, solo con foto.",
  },
  sketch_check: {
    file: "sketch/second-look.ts",
    why: "Copia cifras sin saber qué esperar: una guía la haría adivinar.",
  },
  command: {
    file: "understand/interpret.ts",
    now: correcting,
    trial: ({ surface }) => (surface === "scene" ? ["maqueta", "asistente"] : ["asistente"]),
    why: "Se mide con evals/medir.ts. Falta un banco de frases dichas en la maqueta.",
  },
  component: {
    file: "understand/component.ts",
    trial: ({ said = "" }) =>
      SERVICES.test(plain(said)) ? ["componentes", "instalaciones"] : ["componentes"],
    why: "Se mide con evals/medir.ts.",
  },
  finish: {
    file: "finishes/model.ts",
    trial: () => ["maqueta", "asistente"],
    why: "Se mide con evals/medir.ts.",
  },
  library_photo: {
    file: "library/identify.ts",
    trial: () => ["equipos-de-cocina"],
    why: "Falta un banco de fotos de equipos para medirla.",
  },
  import_names: {
    file: "imports/names.ts",
    trial: () => ["equipos-de-cocina", "leer-plano-equipos"],
    why: "Se mide con evals/medir.ts.",
  },
  import_code_list: { file: "imports/code-list.ts", why: "Copia un listado sin interpretarlo." },
  plan_crops: {
    file: null,
    why: "Mirará recortes de un plano importado. La define Lector, con leer-plano-*.",
  },
};

/** Un desagüe, una ventilación o un enchufe en una pieza o un muro. */
const SERVICES = /\b(?:desagues?|ventilacion(?:es)?|ductos?|gas|agua|enchufes?|electric[ao]s?)\b/;

/** Guías que no van a un modelo de lenguaje, y quién las usa. */
export const WITHOUT_CALL: Partial<Record<SkillName, string>> = {
  "foto-final": "La foto la arma el motor de render: la lee quien ajusta luz, cámara y materiales.",
};

export interface GuideOptions {
  /** Agrega las que están sin medir. Sin decirlo, según `AI_EXPERTS`. */
  trial?: boolean;
  /** Pone delante el oficio de `experts.ts`. Sin decirlo, igual que `trial`. */
  expert?: boolean;
  root?: string;
}

export function guidesFor(
  call: AiCall,
  query: GuideQuery = {},
  { trial = expertsOn(call) }: GuideOptions = {},
): SkillName[] {
  const { now, trial: unmeasured } = GUIDES[call];
  return [...new Set([...(now?.(query) ?? []), ...(trial ? (unmeasured?.(query) ?? []) : [])])];
}

/** La instrucción general va primero y siempre igual, para que se pueda reutilizar entre llamadas. */
export const withGuides = (general: string, texts: readonly string[]): string =>
  [general, ...texts].join("\n\n");

/** La general, con el oficio delante si está encendido. */
export function generalFor(
  call: AiCall,
  general: string,
  { trial = expertsOn(call), expert = trial }: GuideOptions = {},
): string {
  const role = expert ? EXPERTS[call] : null;
  return role ? `${role}\n\n${general}` : general;
}

/** La instrucción completa de una llamada: el oficio si toca, la general y sus guías. */
export async function systemFor(
  call: AiCall,
  general: string,
  query: GuideQuery = {},
  options: GuideOptions = {},
): Promise<string> {
  const names = guidesFor(call, query, options);
  const start = generalFor(call, general, options);
  return names.length === 0 ? start : withGuides(start, await loadSkills(names, options.root));
}
