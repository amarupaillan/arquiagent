import raw from "../../rules/cocina.json" with { type: "json" };
import { EQUIPMENT_KINDS, type EquipmentKind } from "../kinds.ts";

/** Reglas que el revisor sabe calcular. Sus valores están en `rules/cocina.json`. */
export const RULE_IDS = [
  "aisle",
  "between_machines",
  "hot_wet",
  "hot_cold",
  "fryer_flame",
  "gas_wall",
  "hood_cover",
  "hood_short",
  "hood_overhang",
  "hood_missing",
  "hood_floor",
  "hood_near",
  "hood_far",
  "oven_front",
  "fridge_front",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

/** Estas dicen si algo está o no está: no llevan medida. */
const WITHOUT_VALUE: ReadonlySet<RuleId> = new Set<RuleId>([
  "hood_cover",
  "hood_short",
  "hood_missing",
]);
const WITH_KINDS: ReadonlySet<RuleId> = new Set<RuleId>([
  "between_machines",
  "hot_wet",
  "hot_cold",
  "fryer_flame",
  "gas_wall",
  "hood_cover",
  "hood_short",
  "hood_missing",
  "hood_near",
  "hood_far",
  "oven_front",
  "fridge_front",
]);
const WITH_AGAINST: ReadonlySet<RuleId> = new Set<RuleId>(["hot_wet", "hot_cold", "fryer_flame"]);
/** Más que esto es un error de tipeo (centímetros por milímetros, un cero de más). */
const MAX_VALUE_MM = 5000;

export interface RuleSource {
  /** `norm`: se leyó el texto oficial. `reference`: lo tiene que confirmar el arquitecto. */
  kind: "norm" | "reference";
  text: string;
  url?: string;
  /** Día en que se leyó la norma. */
  read_on?: string;
}

export interface Rule {
  title: string;
  /** 0 en las reglas sin medida. */
  value_mm: number;
  kinds: ReadonlySet<EquipmentKind>;
  against: ReadonlySet<EquipmentKind>;
  source: RuleSource;
}

/** Solo las reglas encendidas y bien escritas. */
export type Rules = Partial<Record<RuleId, Rule>>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/**
 * Lee el archivo de reglas. Una regla mal escrita no se usa y queda dicha en `problems`: un error al
 * editarlo no puede dejar la mesa sin abrir. Las pruebas exigen que no haya ninguno.
 */
export function readRules(file: unknown): { rules: Rules; problems: string[] } {
  const rules: Rules = {};
  const problems: string[] = [];
  const written = isObject(file) && isObject(file.rules) ? file.rules : {};
  for (const id of Object.keys(written)) {
    if (!(RULE_IDS as readonly string[]).includes(id)) problems.push(`${id}: no existe esa regla`);
  }
  for (const id of RULE_IDS) {
    const rule = Object.hasOwn(written, id) ? written[id] : undefined;
    const wrong = isObject(rule) ? problemOf(id, rule) : "falta la regla";
    if (wrong !== null) {
      problems.push(`${id}: ${wrong}`);
      continue;
    }
    const good = rule as Record<string, unknown>;
    if (good.enabled === false) continue;
    rules[id] = {
      title: good.title as string,
      value_mm: (good.value_mm as number | undefined) ?? 0,
      kinds: new Set(good.kinds as EquipmentKind[] | undefined),
      against: new Set(good.against as EquipmentKind[] | undefined),
      source: good.source as RuleSource,
    };
  }
  return { rules, problems };
}

function problemOf(id: RuleId, rule: Record<string, unknown>): string | null {
  const { value_mm: value, source } = rule;
  if (typeof rule.enabled !== "boolean") return "`enabled` tiene que ser true o false";
  if (!isText(rule.title)) return "falta `title`";
  if (WITHOUT_VALUE.has(id)) {
    if (value !== undefined) return "no lleva `value_mm`";
  } else if (typeof value !== "number" || !(value > 0 && value <= MAX_VALUE_MM)) {
    return `\`value_mm\` va en milímetros, entre 1 y ${MAX_VALUE_MM}`;
  }
  for (const [key, needed] of [
    ["kinds", WITH_KINDS.has(id)],
    ["against", WITH_AGAINST.has(id)],
  ] as const) {
    const list = rule[key];
    if (!needed) {
      if (list !== undefined) return `no lleva \`${key}\``;
      continue;
    }
    if (!Array.isArray(list) || list.length === 0) return `falta \`${key}\``;
    const unknown = list.find((kind) => !(EQUIPMENT_KINDS as readonly unknown[]).includes(kind));
    if (unknown !== undefined) return `\`${key}\` nombra un equipo que no existe: ${unknown}`;
  }
  if (!isObject(source) || !isText(source.text)) return "falta la fuente (`source.text`)";
  if (source.kind !== "norm" && source.kind !== "reference") {
    return "`source.kind` es norm o reference";
  }
  // Una norma sin dónde leerla no se puede comprobar: entonces es una referencia.
  if (source.kind === "norm" && !(isText(source.url) && isText(source.read_on))) {
    return "una norma necesita `url` y `read_on`; sin eso es reference";
  }
  if (source.url !== undefined && !(isText(source.url) && source.url.startsWith("https://"))) {
    return "`source.url` parte con https://";
  }
  return null;
}

export const { rules: KITCHEN_RULES, problems: RULE_PROBLEMS } = readRules(raw);
