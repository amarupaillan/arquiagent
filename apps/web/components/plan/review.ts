import {
  checkMeasure,
  type Doc,
  hoodsWithoutHeight,
  KITCHEN_RULES,
  looseEnds,
  missingServices,
  type MeasureTarget,
  planDrawing,
  type RuleSource,
  validate,
  type ValidationWarning,
  wrongDimensions,
} from "@arquiagent/plan-core";

import { distanceText, metres } from "./format";
import type { Point } from "./geometry";
import { normFindings } from "./norms";
import { describePiece } from "./pieces";

/**
 * `fix`: algo no calza. `look`: puede estar bien, pero conviene mirarlo. `norm`: no calza con una norma
 * o un valor de referencia. `missing`: falta un dato. Ninguno impide seguir.
 */
export type FindingLevel = "fix" | "look" | "norm" | "missing";
export interface Finding {
  level: FindingLevel;
  text: string;
  /** Piezas que se marcan en el plano al tocarlo. */
  ids: string[];
  /** Dónde está el problema, en mm. Sin él, se marca la primera pieza. */
  at?: Point;
  /** De dónde sale el valor. Solo en `norm`. */
  source?: RuleSource;
}

const withoutMeasures = (text: string): string => text.replace(/\d+(?:,\d+)? (?:mm|cm|m)\b/g, "#");

/**
 * El mismo aviso, aunque el plano haya cambiado y ahora mida otra cosa o vaya en otro lugar de la
 * lista: mientras se corrige, sigue elegido.
 */
export const sameFinding = (a: Finding, b: Finding): boolean =>
  a.level === b.level &&
  withoutMeasures(a.text) === withoutMeasures(b.text) &&
  a.ids.join() === b.ids.join();

/** Va con un número sobre el plano. Lo que falta por anotar no está en ningún lugar. */
export const isMarked = ({ level, ids }: Finding): boolean => level !== "missing" && ids.length > 0;

export interface Written {
  text: string;
  mm: number | null;
  what: string;
  target: MeasureTarget;
}

/** Más cerca que esto no es un pasillo: son dos cosas puestas juntas. */
const TOGETHER_MM = 150;
/** Por menos que esto no pasa una persona. */
const PASSABLE_MM = 500;

/** Todo lo que revisa "Revíselo", en el orden en que se muestra cuando no encuentra nada. */
export const CHECKED = [
  "que puertas y ventanas quepan en su muro y no se pisen",
  "que ningún equipo choque con un muro o con otro equipo",
  "que nada tape el paso de las puertas",
  "que equipos, vanos y cenefas quepan bajo el cielo",
  "que los muros se junten en las esquinas",
  "que las cotas digan lo que mide el plano",
  "que las medidas que leí del croquis sigan calzando",
  "que estén las alturas del cielo, de los equipos y de las campanas",
  "que a los equipos les lleguen sus instalaciones, si ya puso alguna",
] as const;

/** Lo que además se compara con `packages/plan-core/rules/cocina.json`. */
export const CHECKED_RULES = Object.values(KITCHEN_RULES).map(({ title, value_mm, source }) => ({
  title,
  value: value_mm > 0 ? distanceText(value_mm) : null,
  source,
}));

/** Repasa el plano con cálculo, sin IA. `written`: las medidas que se leyeron del croquis. */
export function reviewPlan(doc: Doc, written: readonly Written[] = []): Finding[] {
  const the = (id: string): string => named(doc, id);
  // Por debajo de una campana se pasa igual: no angosta ningún pasillo.
  const hanging = new Set(
    planDrawing(doc).equipment.flatMap((item) => (item.overhead ? [item.id] : [])),
  );
  const findings: Finding[] = validate(doc)
    .filter(({ code, ids }) => code !== "AISLE_TOO_NARROW" || !ids.some((id) => hanging.has(id)))
    .flatMap((warning) => fromWarning(warning, doc));

  for (const loose of looseEnds(doc)) {
    findings.push({
      level: "fix",
      text: `Dos muros casi se juntan: les faltan ${distanceText(loose.gap)}.`,
      ids: [loose.wall_id, loose.near_wall_id],
    });
  }
  for (const wrong of wrongDimensions(doc)) {
    findings.push({
      level: "fix",
      text: `Una cota dice ${metres(wrong.written)} y en el plano son ${metres(wrong.actual)}.`,
      ids: idsOfDimension(doc, wrong.id),
    });
  }
  for (const item of written) {
    if (item.mm === null || item.target.kind === "moved") continue;
    const check = checkMeasure(doc, item.target, item.mm);
    if (check.status !== "mismatch") continue;
    findings.push({
      level: "look",
      text: `El croquis dice ${item.text} (${item.what}) y ahora mide ${metres(check.actual)}. Si lo cambió usted, está bien.`,
      ids: idsOfTarget(item.target),
    });
  }

  if (doc.level.ceiling_h === undefined && Object.keys(doc.ceilings).length === 0) {
    findings.push({ level: "missing", text: "Falta la altura del cielo.", ids: [] });
  }
  const flat = Object.values(doc.equipment).filter((item) => item.height === undefined);
  if (flat.length > 0) {
    findings.push({
      level: "missing",
      text:
        flat.length === 1
          ? `Falta el alto de ${the(flat[0]?.id ?? "")}.`
          : `Falta el alto de ${flat.length} equipos.`,
      ids: flat.map((item) => item.id),
    });
  }
  for (const lack of missingServices(doc)) {
    findings.push({
      level: "missing",
      text: `${lack.message}${lack.assumed ? " Es lo que suele llevar: si no lo necesita, dígamelo." : ""}`,
      ids: [lack.equipment_id],
    });
  }
  for (const point of Object.values(doc.services ?? {})) {
    if (point.equipment_ids.length > 0 || point.state === "demolish") continue;
    findings.push({
      level: "look",
      text: `${capital(the(point.id))} no sirve a ningún equipo.`,
      ids: [point.id],
    });
  }
  const hoods = hoodsWithoutHeight(doc);
  if (hoods.length > 0) {
    findings.push({
      level: "missing",
      text: `Falta a qué altura cuelga ${hoods.length === 1 ? the(hoods[0] ?? "") : `cada una de las ${hoods.length} campanas`}.`,
      ids: hoods,
    });
  }
  findings.push(...normFindings(doc, the));
  const order: FindingLevel[] = ["fix", "look", "norm", "missing"];
  return findings.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

function fromWarning(warning: ValidationWarning, doc: Doc): Finding[] {
  const { ids } = warning;
  const [first, second] = [...ids]
    .sort((a, b) => weight(doc, a) - weight(doc, b))
    .map((id) => named(doc, id));
  const fix = (text: string): Finding[] => [{ level: "fix", text, ids }];
  switch (warning.code) {
    case "OPENING_OUT_OF_WALL":
      return fix(`${capital(first)} no cabe en su muro.`);
    case "OPENING_OVERLAP":
      return fix(`${capital(first)} y ${second} se pisan.`);
    case "EQUIPMENT_WALL_CLASH":
      return fix(`${capital(first)} se mete en un muro.`);
    case "EQUIPMENT_ELEMENT_CLASH":
    case "EQUIPMENT_OVERLAP":
      return fix(`${capital(first)} y ${second} se pisan.`);
    case "DOOR_BLOCKED_BY_EQUIPMENT":
      return fix(`${capital(first)} tapa el paso de la puerta.`);
    case "REF_NOT_FOUND":
      return fix(
        ids.some((id) => Object.hasOwn(doc.dimensions, id))
          ? "Una cota quedó suelta: medía algo que ya no está."
          : "Quedó un dato suelto de algo que ya no está en el plano.",
      );
    case "EQUIPMENT_ABOVE_CEILING":
      return fix(`${capital(first)} no cabe bajo el cielo.`);
    case "OPENING_ABOVE_CEILING":
      return fix(`${capital(first)} pasa del cielo.`);
    case "OPENING_HEIGHTS":
      return fix(`${capital(first)} termina más abajo de donde empieza.`);
    case "EQUIPMENT_ACROSS_LEVELS":
      return [{ level: "look", text: `${capital(first)} queda parte arriba y parte abajo.`, ids }];
    case "SOFFIT_TOO_DEEP":
      return fix(`${capital(first)} baja más que el alto del cielo.`);
    case "AISLE_TOO_NARROW": {
      const gap = Number(/mide (\d+) mm/.exec(warning.message)?.[1]);
      // De ahí para arriba lo revisan las normas, con el ancho mínimo del archivo de reglas.
      if (!(gap >= TOGETHER_MM && gap < PASSABLE_MM)) return [];
      return [
        {
          level: "look",
          text: `Entre ${first} y ${second} quedan ${distanceText(gap)}: por ahí no se pasa.`,
          ids,
        },
      ];
    }
  }
}

/** Se nombra primero lo que se puede correr: el equipo, después el vano, al final el muro. */
const weight = (doc: Doc, id: string): number =>
  Object.hasOwn(doc.equipment, id) ? 0 : Object.hasOwn(doc.openings, id) ? 1 : 2;

const capital = (text: string | undefined): string =>
  text ? text.charAt(0).toUpperCase() + text.slice(1) : "Algo";

const FEMININE_KINDS = new Set(["Puerta", "Ventana", "Cenefa", "Viga", "Canaleta", "Rampa"]);

/** "el muro", "la puerta", "«refrigerador 2 puertas»": el nombre que escribió la persona va tal cual. */
function named(doc: Doc, id: string): string {
  const piece = describePiece(doc, id);
  if (!piece) return "una pieza";
  if (piece.kind === "equipment") return `«${doc.equipment[id]?.label ?? piece.name}»`;
  return `${FEMININE_KINDS.has(piece.name) ? "la" : "el"} ${piece.name.toLowerCase()}`;
}

function idsOfDimension(doc: Doc, id: string): string[] {
  const dimension = doc.dimensions[id];
  if (!dimension) return [];
  return [dimension.from_ref, dimension.to_ref].flatMap((ref) =>
    ref.kind === "wall_end"
      ? [ref.wall_id]
      : ref.kind === "opening_edge"
        ? [ref.opening_id]
        : ref.kind === "equipment"
          ? [ref.equipment_id]
          : [],
  );
}

const idsOfTarget = (target: MeasureTarget): string[] =>
  Object.entries(target).flatMap(([key, value]) => (key === "kind" ? [] : [value]));
