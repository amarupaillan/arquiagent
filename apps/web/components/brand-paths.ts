/**
 * El logo, redibujado sobre una grilla isométrica 2:1 desde la imagen de referencia del dueño. Las
 * coordenadas del isotipo son ejes de línea; las letras son contornos llenos. `scripts/brand-assets.ts`
 * genera los archivos de `public/brand` y los íconos desde aquí.
 */
export const MARK = {
  /** Recuadro del isotipo, con el grosor de la línea incluido. */
  box: { x: 275, y: 459, width: 309, height: 347 },
  stroke: 26,
  /** Marco de adelante, marco de atrás, y la esquina de adentro. */
  lines:
    "M288 535.5L321 519L478 597.5V774.5L445 791L288 712.5Z" +
    "M369 543V498L417 474L571 551V732L530 752.5L369 672L288 712.5M571 551L478 597.5",
  /** El muro de adentro termina cortado en ángulo: va como contorno. */
  stub: "M356 586L382 599V679H356Z",
} as const;

/** Letras de 99 × 132, trazo de 33. */
const GLYPH = {
  A: "M0 0H99V132H66V95H33V132H0ZM33 30V65H66V30Z",
  R: "M0 0H99V95H80L99 132H66L47 95H33V132H0ZM33 30V65H66V30Z",
  Q: "M0 0H99V132H66V154H33V132H0ZM33 30V102H66V30Z",
  U: "M0 0H33V102H66V0H99V132H0Z",
  I: "M0 0H33V132H0Z",
  G: "M0 0H99V30H33V102H66V80H99V132H0Z",
  E: "M0 0H99V30H33V51H99V80H33V102H99V132H0Z",
  N: "M0 0H99V132H66V30H33V132H0Z",
  T: "M0 0H99V30H66V132H33V30H0Z",
} as const;
type Letter = keyof typeof GLYPH;

const GAP = 10;
const widthOf = (letter: Letter): number => (letter === "I" ? 33 : 99);

/** Cada letra con su lugar. */
function set(word: readonly Letter[], x: number, y: number) {
  let at = x;
  return word.map((letter) => {
    const placed = { d: GLYPH[letter], x: at, y };
    at += widthOf(letter) + GAP;
    return placed;
  });
}
const ARQUI = ["A", "R", "Q", "U", "I"] as const;
const AGENT = ["A", "G", "E", "N", "T"] as const;

/** Como en la referencia: dos líneas. */
export const STACKED = {
  box: { x: 275, y: 459, width: 885, height: 347 },
  letters: [...set(ARQUI, 625, 479), ...set(AGENT, 625, 652)],
};
/** En una línea, para la cabecera. */
export const HORIZONTAL = {
  box: { x: 275, y: 459, width: 1400, height: 347 },
  letters: [...set(ARQUI, 625, 566.5), ...set(AGENT, 1140, 566.5)],
};
