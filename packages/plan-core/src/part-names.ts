import { type Component, groupOf, type PartSpec, type Surface } from "@arquiagent/ops-schema";

import type { EquipmentKind } from "./kinds.ts";
import { human } from "./names.ts";

type Word = readonly [article: "el" | "la" | "los" | "las", one: string, many: string];

/** Cómo se llaman las partes que dibuja el generador. Una que no está aquí se nombra como la llamó él. */
const WORDS: Readonly<Record<string, Word>> = {
  shelf: ["la", "repisa", "repisas"],
  tray: ["la", "bandeja", "bandejas"],
  door: ["la", "puerta", "puertas"],
  window: ["el", "vidrio", "vidrios"],
  glass: ["el", "vidrio", "vidrios"],
  handle: ["la", "manilla", "manillas"],
  grip: ["la", "manilla", "manillas"],
  grip_left: ["la", "manilla izquierda", "manillas"],
  grip_right: ["la", "manilla derecha", "manillas"],
  bowl: ["la", "taza", "tazas"],
  faucet: ["la", "llave", "llaves"],
  tap: ["la", "perilla de la llave", "perillas de la llave"],
  leg: ["la", "pata", "patas"],
  legs: ["las", "patas", "patas"],
  pot: ["el", "macetero", "maceteros"],
  foliage: ["las", "hojas", "hojas"],
  post: ["el", "pilar", "pilares"],
  joint: ["la", "unión", "uniones"],
  drain: ["el", "desagüe", "desagües"],
  notch: ["la", "hendidura", "hendiduras"],
  core: ["la", "construcción", "construcciones"],
  cladding: ["el", "revestimiento", "revestimientos"],
  paint: ["la", "pintura", "pinturas"],
  wheel: ["la", "rueda", "ruedas"],
  splashback: ["el", "respaldo", "respaldos"],
  splash: ["el", "respaldo", "respaldos"],
  top: ["la", "cubierta", "cubiertas"],
  table: ["la", "mesa", "mesas"],
  body: ["el", "cuerpo", "cuerpos"],
  hood: ["la", "campana", "campanas"],
  filter: ["el", "filtro", "filtros"],
  duct: ["el", "ducto", "ductos"],
  vent: ["la", "ventilación", "ventilaciones"],
  knob: ["la", "perilla", "perillas"],
  burner: ["el", "quemador", "quemadores"],
  grate: ["la", "parrilla", "parrillas"],
  bar: ["la", "barra", "barras"],
  basket: ["el", "canastillo", "canastillos"],
  bin: ["el", "contenedor", "contenedores"],
  pan: ["la", "bandeja", "bandejas"],
  lid: ["la", "tapa", "tapas"],
  hook: ["el", "gancho", "ganchos"],
  bracket: ["el", "soporte", "soportes"],
  rail: ["el", "riel", "rieles"],
  lip: ["el", "borde", "bordes"],
  panel: ["el", "panel", "paneles"],
  column: ["la", "columna", "columnas"],
  plinth: ["el", "zócalo", "zócalos"],
  leaf: ["la", "hoja", "hojas"],
  mullion: ["la", "división", "divisiones"],
  frame_top: ["el", "marco de arriba", "marcos"],
  frame_bottom: ["el", "marco de abajo", "marcos"],
  frame_start: ["el", "marco de un lado", "marcos"],
  frame_end: ["el", "marco del otro lado", "marcos"],
  strip: ["la", "lama", "lamas"],
  kick_left: ["la", "plancha de abajo izquierda", "planchas de abajo"],
  kick_right: ["la", "plancha de abajo derecha", "planchas de abajo"],
  glass_left: ["el", "vidrio izquierdo", "vidrios"],
  glass_right: ["el", "vidrio derecho", "vidrios"],
  hinge: ["la", "bisagra", "bisagras"],
  tank: ["el", "estanque", "estanques"],
  valve: ["la", "válvula", "válvulas"],
  display: ["la", "pantalla", "pantallas"],
  cartridge: ["el", "cartucho", "cartuchos"],
  plate: ["la", "placa", "placas"],
  threshold: ["el", "umbral", "umbrales"],
};
const LEVELS: ReadonlySet<EquipmentKind> = new Set([
  "shelving",
  "wall_shelf",
  "wire_shelving",
  "wire_wall_shelf",
]);
const LEVEL: Word = ["el", "nivel", "niveles"];

const wordOf = (group: string, kind?: EquipmentKind): Word | undefined =>
  group === "shelf" && kind !== undefined && LEVELS.has(kind) ? LEVEL : WORDS[group];

/** "la repisa 2", "las puertas", "el nivel 1 (el de abajo)". */
export function partName(
  part: string,
  { kind, spec, count }: { kind?: EquipmentKind; spec?: PartSpec; count?: number } = {},
): string {
  if (spec?.name) return `«${spec.name}»`;
  const group = groupOf(part);
  const word = Object.hasOwn(WORDS, group) ? wordOf(group, kind) : undefined;
  if (word === undefined) return `«${part.replaceAll("_", " ")}»`;
  const [article, one, many] = word;
  if (part === group) {
    const several = many !== one && SEVERAL.has(group);
    return several ? `${article === "el" ? "los" : "las"} ${many}` : `${article} ${one}`;
  }
  const n = Number(part.slice(group.length + 1));
  if (count === 1) return `${article} ${one}`;
  const end =
    group !== "shelf"
      ? ""
      : n === 1
        ? ` (${article === "el" ? "el" : "la"} de abajo)`
        : n === count
          ? ` (${article === "el" ? "el" : "la"} de arriba)`
          : "";
  return `${article} ${one} ${n}${end}`;
}
/** Grupos que normalmente traen varias partes. */
const SEVERAL = new Set(
  "shelf tray door window handle bowl faucet leg post joint drain notch wheel filter knob burner grate bar basket bin pan lid hook bracket rail lip strip hinge cartridge".split(
    " ",
  ),
);

/** "4 niveles", "1 taza". */
export function countWords(group: string, count: number, kind?: EquipmentKind): string {
  const word = Object.hasOwn(WORDS, group) ? wordOf(group, kind) : undefined;
  if (word === undefined) return `${count} de «${group.replaceAll("_", " ")}»`;
  return `${count} ${count === 1 ? word[1] : word[2]}`;
}

/** "rejilla, con una varilla cada 25 mm". */
export function surfaceWords({ kind, pitch }: Surface): string {
  const every = (what: string): string =>
    pitch === undefined ? "" : `, con ${what} cada ${mmWords(pitch)}`;
  switch (kind) {
    case "solid":
      return "lámina lisa";
    case "grid":
      return `rejilla${every("una varilla")}`;
    case "bars":
      return `barras paralelas${every("una")}`;
    case "perforated":
      return `lámina perforada${every("un hoyo")}`;
    case "frame":
      return "solo el marco";
    case "rails":
      return "correderas para bandejas";
    case "hooks":
      return "ganchos para bandejas";
  }
}
const mmWords = (mm: number): string =>
  mm < 100 ? `${String(mm).replace(".", ",")} mm` : human(mm);

/** "acero-inox-304" → "acero inox 304". */
export const materialWords = (material: string): string => material.replace(/[-_]+/g, " ");

/** Lo que distingue a una pieza de la normal, en pocas palabras. Vacío: es la de siempre. */
export function componentWords(component: Component | undefined, kind?: EquipmentKind): string[] {
  if (component === undefined) return [];
  const out = component.material ? [`de ${materialWords(component.material)}`] : [];
  for (const part of Object.keys(component.parts).sort(byPart)) {
    const spec = component.parts[part] ?? {};
    const count = component.parts[groupOf(part)]?.count;
    if (spec.count !== undefined) out.push(countWords(part, spec.count, kind));
    const said = specWords(spec);
    if (said.length > 0) {
      const name = partName(part, {
        spec,
        ...(kind ? { kind } : {}),
        ...(count === undefined ? {} : { count }),
      });
      out.push(`${name}: ${said.join(", ")}`);
    }
  }
  return out;
}

/** Qué se le cambió a una parte, sin contar cuántas hay. */
export function specWords(spec: PartSpec): string[] {
  const { surface, material, hidden, z, size, shift, shape } = spec;
  const sizes = size
    ? [
        size.w === undefined ? null : `${human(size.w)} de ancho`,
        size.d === undefined ? null : `${human(size.d)} de fondo`,
        size.h === undefined ? null : `${human(size.h)} de alto`,
      ].filter((text) => text !== null)
    : [];
  return [
    ...(hidden === true ? ["sacada"] : []),
    ...(shape ? ["agregada"] : []),
    ...(surface ? [surfaceWords(surface)] : []),
    ...(material ? [`de ${materialWords(material)}`] : []),
    ...(z === undefined ? [] : [`a ${human(z)} de la base`]),
    ...sizes,
    ...(shift && Object.values(shift).some((mm) => mm) ? ["corrida de lugar"] : []),
  ];
}

/** Primero el grupo y después sus partes por número. */
export function byPart(a: string, b: string): number {
  const [ga, gb] = [groupOf(a), groupOf(b)];
  if (ga !== gb) return ga < gb ? -1 : 1;
  return (Number(a.slice(ga.length + 1)) || 0) - (Number(b.slice(gb.length + 1)) || 0);
}
