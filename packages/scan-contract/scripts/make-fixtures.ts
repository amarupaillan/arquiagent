import { writeFile } from "node:fs/promises";

/**
 * The L-shaped test kitchen, invented. The truth is in mm; the scan divides it by MM_PER_UNIT, a
 * number that the scale engine has to find again. L-shaped so that a mirrored room shows (D31).
 */
const MM_PER_UNIT = 1250;
const s = (mm: number) => Number((mm / MM_PER_UNIT).toFixed(6));
const p3 = (x: number, y: number, z: number) => ({ x: s(x), y: s(y), z: s(z) });

const corners = [
  [0, 0],
  [0, 4000],
  [3000, 4000],
  [3000, 2500],
  [5000, 2500],
  [5000, 0],
] as const;
const boxes = [
  // Against the wall x = 0.
  { id: "b1", x: 400, y: 2000, z: 0, w: 900, d: 800, h: 1700, angle: 90, note: "horno" },
  // Against the wall y = 0.
  { id: "b2", x: 2600, y: 350, z: 0, w: 2400, d: 700, h: 900, angle: 180, note: "mesón" },
  // Hood over a range, against the wall y = 4000.
  { id: "b3", x: 1500, y: 3550, z: 0, w: 1200, d: 900, h: 900, angle: 0, note: "cocina" },
  { id: "b4", x: 1500, y: 3500, z: 2000, w: 1600, d: 1000, h: 500, angle: 0, note: "campana" },
];
const Q = Math.SQRT1_2;
const photo = (id: string, x: number, y: number, sees: string[], key: boolean) => ({
  id,
  file: `${id}.jpg`,
  width_px: 1600,
  height_px: 1200,
  position: p3(x, y, 1500),
  // Looks along +y with the horizon level.
  rotation: [Q, -Q, 0, 0],
  focal_px: 1150,
  key,
  sees,
});

const geometry = {
  version: 1,
  units: "scan",
  engine: { name: "synthetic", version: "1" },
  corners: corners.map(([x, y], i) => ({
    id: `c${i + 1}`,
    x: s(x),
    y: s(y),
    sigma: 0.004,
    seen: true,
  })),
  walls: corners.map((_, i) => ({
    id: `m${i + 1}`,
    from: `c${i + 1}`,
    to: `c${((i + 1) % corners.length) + 1}`,
    support: 0.8,
    sigma: 0.004,
  })),
  ceiling: { height: s(2700), sigma: 0.008 },
  openings: [
    {
      id: "v1",
      wall: "m6",
      offset: s(3700),
      width: s(900),
      bottom: 0,
      height: s(2050),
      sigma: 0.006,
      hint: "door",
    },
    {
      id: "v2",
      wall: "m5",
      offset: s(700),
      width: s(1200),
      bottom: s(1050),
      height: s(1000),
      sigma: 0.006,
      hint: "window",
    },
  ],
  boxes: boxes.map(({ id, x, y, z, w, d, h, angle }) => ({
    id,
    center: p3(x, y, z),
    width: s(w),
    depth: s(d),
    height: s(h),
    angle,
    sigma: 0.008,
    photos: id === "b1" || id === "b3" ? ["f1"] : ["f2"],
  })),
  photos: [
    photo("f1", 2000, 800, ["m1", "m2", "b1", "b3"], true),
    photo("f2", 2500, 1200, ["m2", "b2", "b4"], true),
    photo("f3", 3500, 1200, ["m4", "m5", "v2"], false),
  ],
  warnings: [],
};

const est = (mm: number, error_mm = 20) => ({ mm, estimada: { error_mm, referencia: "r1" } });
const sides = corners.map(([x, y], i) => {
  const [nx, ny] = corners[(i + 1) % corners.length] ?? [0, 0];
  return Math.hypot(nx - x, ny - y);
});
const result = {
  puntos: corners,
  muros: sides.map((mm, i) => (i === 5 ? { mm, con: "laser" } : est(mm))),
  altura: est(2700),
  espesor: null,
  diagonales: [],
  vanos: [
    {
      muro: 5,
      tipo: "puerta",
      bisagra: "izquierda",
      desde: est(3700),
      ancho: est(900),
      alto: est(2050),
      antepecho: { mm: 0 },
    },
    {
      muro: 4,
      tipo: "ventana",
      bisagra: "izquierda",
      desde: est(700),
      ancho: est(1200),
      alto: est(1000),
      antepecho: est(1050),
    },
  ],
  escuadra: "supuesta",
  avisos: [],
  equipos: boxes.map(({ id, x, y, z, w, d, h, angle, note }) => ({
    id,
    nombre: note,
    x,
    y,
    giro: angle,
    ancho: est(w),
    fondo: est(d),
    alto: est(h),
    base: est(z),
    confirmado: id === "b2",
  })),
  instalaciones: [
    { id: "i1", tipo: "gas", x: 1500, y: 4000, altura: est(600), muro: 1, confirmado: false },
    { id: "i2", tipo: "desague", x: 2000, y: 200, altura: { mm: 0 }, confirmado: false },
  ],
  escala: {
    provisional: false,
    referencias: [
      { id: "r1", tipo: "laser", nombre: "el muro de la puerta", mm: 5000, error_mm: 2 },
    ],
  },
};

for (const [name, value] of Object.entries({
  "geometry-l-kitchen": geometry,
  "result-v2-l-kitchen": result,
})) {
  const file = new URL(`../fixtures/${name}.json`, import.meta.url);
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}
