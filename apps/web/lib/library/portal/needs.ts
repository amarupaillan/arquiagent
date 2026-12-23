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

/** Qué se está midiendo: "3 kW" y "9 kW" se contradicen aunque los rótulos sean distintos. */
const QUANTITIES: ReadonlyArray<readonly [string, RegExp]> = [
  ["flow", /m³\/h|m3\/h|l\/h|l\/min|cfm|gpm/i],
  ["watts", /\d\s*(?:k?w|hp|btu|kcal)/i],
  ["volts", /\d\s*v(?![a-z])/i],
  ["size", /\d\s*(?:mm|cm|["”″]|in(?:ch)?(?![a-z])|pulg)|\bdn\s*\d/i],
];
const quantityOf = (value: string): string =>
  QUANTITIES.find(([, pattern]) => pattern.test(value))?.[0] ?? "text";

/** Requisitos con rótulo y valor en la misma línea: "Desagüe: 50 mm" o una fila de tabla. */
export function readNeeds(markdown: string): Need[] {
  const found = new Map<string, Need>();
  for (const raw of markdown.slice(0, 200_000).split("\n")) {
    const line = raw.trim();
    if (line.length > 600) continue;
    // Las casillas vacías cuentan: dicen que el valor es de otra columna.
    const [label = "", ...values] = (
      line.startsWith("|")
        ? line.replace(/^\||\|$/g, "").split("|")
        : line
            .replace(/^[\s*#-]+/, "")
            .split(/:(.*)/s)
            .slice(0, 2)
    ).map(tidy);
    const words = plain(label.replace(/\([^)]*\)$/, ""));
    const type = LABELS.find(([, pattern]) => pattern.test(words))?.[0];
    const real = values.filter((value) => value !== "" && !NOTHING.test(value));
    const [value] = real;
    if (!type || value === undefined || real.some((other) => other.length > MAX_SPEC)) continue;
    // Una fila con varias columnas es de varios modelos: no se sabe cuál es este.
    const several = values.some((other) => other !== value);
    const key = `${type}:${quantityOf(value)}`;
    const source = `${label}: ${real.join(" / ")}`;
    const before = found.get(key);
    const same = !several && (!before || before.spec === value);
    found.set(key, {
      type,
      spec: same ? value : null,
      source: (before && before.source !== source ? `${before.source} · ${source}` : source).slice(
        0,
        300,
      ),
    });
  }
  return [...found.values()];
}

const tidy = (text: string): string => text.replace(/\*+/g, "").replace(/\s+/g, " ").trim();
