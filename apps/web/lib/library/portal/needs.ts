import { plain } from "../kinds.ts";

/** Lo que un equipo necesita en el lugar. Los nombres los comparte la revisión de normas. */
export const NEEDS = ["water_cold", "water_hot", "drain", "gas", "power", "exhaust"] as const;
export type NeedType = (typeof NEEDS)[number];
export interface Need {
  type: NeedType;
  /** Tal como lo dice la página. null: da dos valores distintos y no se elige. */
  spec: string | null;
  /** La frase de donde salió. */
  source: string;
}

/** Solo rótulos que no dejan dudas: "agua" a secas no dice si es fría o caliente. */
const LABELS: ReadonlyArray<readonly [NeedType, RegExp]> = [
  [
    "water_cold",
    /^(?:conexion (?:de |a )?)?(?:agua fria|cold water)(?: supply| inlet| connection)?$/,
  ],
  [
    "water_hot",
    /^(?:conexion (?:de |a )?)?(?:agua caliente|hot water)(?: supply| inlet| connection)?$/,
  ],
  [
    "drain",
    /^(?:conexion (?:de |a )?)?(?:desague|drenaje|(?:water )?drain|waste ?water)(?: outlet| connection| diameter| size)?$/,
  ],
  [
    "gas",
    /^(?:conexion (?:de |a )?gas|gas (?:connection|inlet|supply|type|consumption)|consumo de gas|tipo de gas|potencia (?:de |a )?gas)$/,
  ],
  [
    "power",
    /^(?:potencia(?: electrica)?|consumo electrico|voltaje|tension(?: electrica)?|alimentacion electrica|conexion electrica|connected load|power(?: rating| consumption| supply)?|voltage|electrical (?:connection|supply|rating)|rated power)$/,
  ],
  [
    "exhaust",
    /^(?:caudal de (?:extraccion|evacuacion)|extraccion(?: de aire)?|exhaust(?: air)?(?: volume| flow| rate| connection)?)$/,
  ],
];
const NOTHING = /^(?:-+|–|—|no|none|n\/?a|no aplica|not required|0)$/i;
const MAX_SPEC = 80;

/** Requisitos con rótulo y valor en la misma línea: "Desagüe: 50 mm" o una fila de tabla. */
export function readNeeds(markdown: string): Need[] {
  const found = new Map<string, Need>();
  for (const line of markdown.slice(0, 200_000).split("\n")) {
    if (line.length > 600) continue;
    const cells = line.trim().startsWith("|")
      ? line.split("|").map((cell) => cell.trim())
      : line.replace(/^[\s*#-]+/, "").split(/:(.*)/s);
    const [label = "", value = "", ...more] = cells.map((cell) => tidy(cell)).filter(Boolean);
    const words = plain(label.replace(/\([^)]*\)$/, ""));
    const type = LABELS.find(([, pattern]) => pattern.test(words))?.[0];
    if (!type || value === "" || NOTHING.test(value) || value.length > MAX_SPEC) continue;
    // Una fila con varias columnas es de varios modelos: no se sabe cuál es este.
    const several = line.trim().startsWith("|") && more.some((other) => other !== value);
    const key = `${type}:${words}`;
    const before = found.get(key);
    const same = !before || before.spec === value;
    found.set(key, {
      type,
      spec: several || !same ? null : value,
      source: (before?.source ?? `${label}: ${[value, ...more].join(" / ")}`).slice(0, 300),
    });
  }
  return [...found.values()];
}

const tidy = (text: string): string => text.replace(/\*+/g, "").replace(/\s+/g, " ").trim();
