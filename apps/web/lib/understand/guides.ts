import {
  loadSkills,
  pickServiceSkills,
  pickSkills,
  type SkillName,
  type SkillQuery,
} from "./knowledge.ts";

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
  | "plan_crops"
  | "services"
  | "photo_review";

export type GuideQuery = Partial<SkillQuery> & {
  /** El pedido lleva una foto. */
  photo?: boolean;
};

export interface CallGuides {
  /** Archivo que hace la llamada, desde `lib/`. null: todavía no existe. */
  file: string | null;
  /** Las que recibe hoy. */
  now?: (query: GuideQuery) => SkillName[];
  /** Escritas y sin medir: solo las usan las mediciones de `evals/`. */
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
      query.photo ? pickSkills({ ...query, surface: "sketch" }) : correcting(query),
    why: "Se mide con evals/sketch/measure.ts --guides.",
  },
  sketch_check: {
    file: "sketch/second-look.ts",
    why: "Copia cifras sin saber qué esperar: una guía la haría adivinar.",
  },
  command: {
    file: "understand/interpret.ts",
    now: correcting,
    trial: ({ surface }) =>
      surface === "scene" ? ["maqueta"] : surface === "plan" ? ["equipos-instalacion"] : [],
    why: "Falta un banco de frases dichas en la maqueta para medir la suya.",
  },
  component: {
    file: "understand/component.ts",
    trial: () => ["componentes"],
    why: "Se mide con evals/componentes.ts.",
  },
  finish: {
    file: "finishes/model.ts",
    trial: () => ["maqueta"],
    why: "Se mide con evals/finishes.ts --guides.",
  },
  library_photo: {
    file: "library/identify.ts",
    trial: () => ["equipos-de-cocina", "equipos-familias"],
    why: "Falta un banco de fotos de equipos para medirla.",
  },
  import_names: {
    file: "imports/names.ts",
    trial: () => ["equipos-de-cocina", "equipos-familias"],
    why: "Falta leer-plano-equipos, y un banco de nombres para medir.",
  },
  import_code_list: { file: "imports/code-list.ts", why: "Copia un listado sin interpretarlo." },
  plan_crops: {
    file: null,
    why: "Mirará recortes de un plano importado. La define Lector, con leer-plano-*.",
  },
  services: {
    file: null,
    trial: ({ said }) => pickServiceSkills(said),
    why: "Responderá sobre agua, desagüe, gas, electricidad, extracción e incendio. Casos en knowledge/instalaciones/casos.md.",
  },
  photo_review: {
    file: null,
    trial: () => ["foto-final"],
    why: "Mirará una foto terminada y dirá qué se ve falso. La define Render.",
  },
};

export interface GuideOptions {
  /** Agrega las que están sin medir. Solo para `evals/`. */
  trial?: boolean;
  root?: string;
}

export function guidesFor(
  call: AiCall,
  query: GuideQuery = {},
  { trial = false }: GuideOptions = {},
): SkillName[] {
  const { now, trial: unmeasured } = GUIDES[call];
  return [...new Set([...(now?.(query) ?? []), ...(trial ? (unmeasured?.(query) ?? []) : [])])];
}

/** La instrucción general va primero y siempre igual, para que se pueda reutilizar entre llamadas. */
export const withGuides = (general: string, texts: readonly string[]): string =>
  [general, ...texts].join("\n\n");

/** La instrucción completa de una llamada: la general y sus guías. */
export async function systemFor(
  call: AiCall,
  general: string,
  query: GuideQuery = {},
  options: GuideOptions = {},
): Promise<string> {
  const names = guidesFor(call, query, options);
  return names.length === 0 ? general : withGuides(general, await loadSkills(names, options.root));
}
