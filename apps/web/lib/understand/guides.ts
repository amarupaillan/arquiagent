import { EXPERTS, expertsOn } from "./experts.ts";
import {
  loadSkills,
  pickServiceSkills,
  pickSkills,
  type SkillName,
  type SkillQuery,
} from "./knowledge.ts";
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
  | "plan_crops"
  | "services"
  | "photo_review"
  | "section";

export type GuideQuery = Partial<SkillQuery> & {
  /** El pedido lleva una foto. */
  photo?: boolean;
  /** Lo que dicen los textos y códigos de un recorte de plano. */
  written?: readonly string[];
  /** El pedido lleva los nombres de las capas. */
  layers?: boolean;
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

/**
 * Cuántas guías, además de la de oficio. Un recorte es denso y lleva su tope aparte (`GUIDE_LETTERS`):
 * partirlas más dejaría fuera los casos resueltos, que son lo que más enseña.
 */
const PLAN_GUIDES = 2;
const ABOUT: ReadonlyArray<readonly [SkillName, RegExp]> = [
  [
    "leer-plano-autoservicio",
    /autoservicio|salad|ensalada|bandeja|cubierto|postre|sopa|jugo|aliño|tazon|grab|\bcaja\b|control/,
  ],
  [
    "leer-plano-mobiliario",
    /baño|\bwc\b|locker|camarin|vestidor|oficina|comedor|hombres|mujeres|personas|servicios higienicos/,
  ],
  ["leer-plano-estructura", /\bsube\b|\bbaja\b|shaft|ascensor|montacarga|escalera|antepecho|losa/],
  [
    "leer-plano-instalaciones",
    /tablero|desag|\bred\b|deteccion|ducto|generador|kva|incendio|cañeria|gabinete|biodigestor/,
  ],
  [
    "leer-plano-equipos",
    /cocina|lavado|bodega|camara|preelab|reposteria|\b[a-z]{1,2}\d{1,3}[a-z]?\b/,
  ],
];

/** La de oficio y las dos que más nombran los textos de esa zona. */
function planGuides({ written = [], layers = false }: GuideQuery): SkillName[] {
  if (layers) return ["leer-plano-oficio", "leer-plano-capas"];
  const words = written.map((text) => text.normalize("NFC").toLowerCase());
  const scored = ABOUT.map(([name, about]) => ({
    name,
    // Sin tildes en las vocales, con la eñe.
    count: words.filter((text) => about.test(text.replace(/[áéíóú]/g, (v) => VOWELS[v] ?? v)))
      .length,
  })).filter(({ count }) => count > 0);
  const best = scored.sort((a, b) => b.count - a.count).slice(0, PLAN_GUIDES);
  // Un dibujo sin nada escrito se entiende por sus líneas.
  const names = best.length > 0 ? best.map(({ name }) => name) : UNWRITTEN;
  return ["leer-plano-oficio", ...names];
}
const VOWELS: Readonly<Record<string, string>> = { á: "a", é: "e", í: "i", ó: "o", ú: "u" };
const UNWRITTEN: readonly SkillName[] = ["leer-plano-dibujo", "leer-plano-estructura"];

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
    // Solo la del primer tema: con la general, o con dos, se pasa del largo permitido.
    trial: ({ said = "" }) => [
      "componentes",
      ...(SERVICES.test(plain(said)) ? pickServiceSkills(said).slice(1, 2) : []),
    ],
    why: "Se mide con evals/medir.ts.",
  },
  finish: {
    file: "finishes/model.ts",
    trial: () => ["maqueta", "asistente"],
    why: "Se mide con evals/medir.ts.",
  },
  library_photo: {
    file: "library/identify.ts",
    trial: () => ["equipos-de-cocina", "equipos-familias"],
    why: "Falta un banco de fotos de equipos para medirla.",
  },
  import_names: {
    file: "imports/names.ts",
    trial: () => ["equipos-de-cocina", "equipos-familias"],
    why: "Se mide con evals/medir.ts. leer-plano-equipos enseña a ver un dibujo, y esta llamada no lo ve.",
  },
  import_code_list: { file: "imports/code-list.ts", why: "Copia un listado sin interpretarlo." },
  plan_crops: {
    file: "imports/crops.ts",
    trial: (query) => planGuides(query),
    why: "Se mide con evals/medir.ts, y con los planos de la oficina en evals/plano.ts. Con capas todavía no se le pregunta: el trazo no las trae.",
  },
  section: {
    file: "section/read-photo.ts",
    trial: () => ["leer-corte"],
    why: "Apagada (NEXT_PUBLIC_AI_SECTION_PHOTO) hasta medirla en el Mac con knowledge/leer-corte/casos.md.",
  },
  services: {
    file: null,
    trial: ({ said }) => [...pickServiceSkills(said), "equipos-instalacion"],
    why: "Responderá sobre agua, desagüe, gas, electricidad, extracción e incendio. Casos en knowledge/instalaciones/casos.md.",
  },
  photo_review: {
    file: null,
    trial: () => ["foto-final"],
    why: "Mirará una foto terminada y dirá qué se ve falso. La define Render.",
  },
};

/** Un desagüe, una ventilación o un enchufe en una pieza o un muro. */
const SERVICES = /\b(?:desagues?|ventilacion(?:es)?|ductos?|gas|agua|enchufes?|electric[ao]s?)\b/;

/** Letras de guías por llamada. Cada mil son unos 300 tokens. */
export const GUIDE_LETTERS = (call: AiCall): number =>
  call === "plan_crops" ? 17_000 : call === "services" ? 19_000 : 12_000;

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
