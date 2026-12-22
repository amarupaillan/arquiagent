import type { SurveyResult } from "../../lib/surveys/result.ts";

/** Pieza en L asimétrica: así se nota si sale espejada. En mm, y hacia arriba, sentido del reloj. */
export const ele = (): SurveyResult => ({
  puntos: [
    [0, 0],
    [0, 4000],
    [3000, 4000],
    [3000, 2500],
    [5000, 2500],
    [5000, 0],
  ],
  muros: [
    { mm: 4000, con: "laser" },
    { mm: 3000, con: "laser" },
    { mm: 1500, con: "huincha" },
    { mm: 2000 },
    { mm: 2500, con: "laser" },
    { mm: 5000, con: "laser" },
  ],
  altura: { mm: 2600, con: "laser" },
  espesor: { mm: 200, con: "huincha" },
  diagonales: [],
  vanos: [
    {
      muro: 1,
      tipo: "ventana",
      bisagra: "izquierda",
      desde: { mm: 700, con: "laser" },
      ancho: { mm: 1200, con: "laser" },
      alto: { mm: 1000 },
      antepecho: { mm: 1050, con: "laser" },
    },
    {
      muro: 5,
      tipo: "puerta",
      bisagra: "derecha",
      desde: { mm: 300, con: "laser" },
      ancho: { mm: 900, con: "laser" },
      alto: { mm: 2050, con: "laser" },
      antepecho: { mm: 0 },
    },
  ],
  escuadra: "medida",
  avisos: [],
});

export const box = (w: number, d: number): SurveyResult => ({
  ...ele(),
  puntos: [
    [0, 0],
    [0, d],
    [w, d],
    [w, 0],
  ],
  muros: [{ mm: d }, { mm: w }, { mm: d }, { mm: w }],
  vanos: [],
});
