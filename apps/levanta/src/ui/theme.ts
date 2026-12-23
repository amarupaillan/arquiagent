import { StyleSheet, type TextStyle } from "react-native";
import { platform } from "../platform";
import tokens from "../tokens.json";

export { tokens };

export const color = Object.fromEntries(
  Object.entries(tokens.color).map(([name, { valor }]) => [name, valor]),
) as Record<keyof typeof tokens.color, string>;

export type Size = keyof typeof tokens.letra.escala;
type Weight = 400 | 500 | 600;

const FAMILY: Record<Weight, string> = {
  400: "Jost_400Regular",
  500: "Jost_500Medium",
  600: "Jost_600SemiBold",
};
export const font = (weight: Weight): string => FAMILY[weight];

/**
 * How much each size may grow with the system's letters. Explanations grow the most; what is already
 * large stops before a long word such as "referenciarme" no longer fits in a line.
 */
export const GROWS: Record<Size, number> = {
  cifra: 1.1,
  titulo: 1.3,
  medida: 1.4,
  hoja: 1.4,
  tecla: 1.1,
  boton: 2,
  segundo: 2.2,
  cuerpo: 2.5,
  cota: 1,
  rotulo: 2,
};

export function letter(size: Size, weight?: Weight, grows = GROWS[size]): TextStyle {
  const { tamano, linea, peso } = tokens.letra.escala[size];
  const zoom = Math.min(platform.letterZoom, grows);
  return {
    fontSize: tamano * zoom,
    lineHeight: linea * zoom,
    fontFamily: FAMILY[weight ?? (peso as Weight)],
  };
}

export const line = { borderWidth: tokens.borde.grosor, borderRadius: tokens.borde.radio };
export const gap = {
  edge: tokens.espacio.borde,
  buttons: tokens.espacio.entre_botones,
  blocks: tokens.espacio.entre_bloques,
  step: tokens.espacio.paso,
};

/** Sizes that `componentes.md` gives and the tokens do not have. */
export const parts = {
  camera: 508,
  cameraHalfway: 490,
  cameraLargeLetters: 300,
  flash: 4,
  flashMs: 120,
  pauseVeil: 0.62,
  pauseCircle: 88,
  round: 46,
  roundTop: 58,
  seal: 32,
  ring: 140,
  photo: { width: 108, height: 132, gap: 9 },
  stepMark: 24,
  row: 36,
  tag: 24,
  end: 30,
  endSmall: 24,
  lens: 120,
  lensZoom: 2.2,
} as const;

/** From here on, the letters are so large that the screens change shape. */
export const LARGE = 1.6;

export const row: { flexDirection: "row" } = { flexDirection: "row" };
export const cover = StyleSheet.absoluteFill;

/** A colour of the design with something of the one behind showing through: `#RRGGBB` and 0 to 1. */
export const faded = (hex: string, part: number): string =>
  hex +
  Math.round(part * 255)
    .toString(16)
    .padStart(2, "0");

/** Between two colours of the design, for the made-up photos. */
export function between(from: string, to: string, part: number): string {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(at(from, i) + (at(to, i) - at(from, i)) * part));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
