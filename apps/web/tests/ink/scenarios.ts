import type { PlanDoc } from "../../../../packages/plan-contract/src/index";
import type { InkReading } from "../../lib/ink/recognise";
import type { Stroke } from "../../lib/ink/strokes";
import { arc, between, draw, glass, type Hand, headOf, pick, type Pt, write } from "./hand";

/** Una marca que la mano sintética quiso hacer, y qué lecturas serían correctas. */
export interface Scenario {
  strokes: Stroke[];
  /** ¿Es justo la orden que se quiso dar? */
  right: (readings: InkReading[]) => boolean;
  about: string;
}

export type Fixture = { name: "simple" | "ell"; doc: PlanDoc };
export type Gesture = (h: Hand, fixture: Fixture) => Scenario | null;

const one = (readings: InkReading[]) => (readings.length === 1 ? readings[0]?.result : undefined);
const same = (value: unknown, expected: unknown): boolean =>
  JSON.stringify(value) === JSON.stringify(expected);

/** Tamaño pensado en px de pantalla, llevado a mm del plano. */
const mm = (h: Hand, px: number): number => px / h.pxPerMm;

const pieces = (f: Fixture) => Object.values(f.doc.equipment);
const boxOf = (item: PlanDoc["equipment"][string]) => {
  const turned = Math.abs(item.rotation % 180) === 90;
  return {
    w: turned ? item.footprint.d : item.footprint.w,
    d: turned ? item.footprint.w : item.footprint.d,
    ...item.position,
  };
};
/** Lavaplatos o refrigerador: no comparte su lugar con otra pieza. */
const lone = (f: Fixture) =>
  pieces(f).find((item) => item.id === "e1") as (typeof f.doc.equipment)[string];

const bars = (h: Hand, c: Pt, w: number, d: number): Stroke[] => {
  const tilt = between(h.r, -0.12, 0.12);
  const at = (x: number, y: number): Pt => ({ x: c.x + x - y * tilt, y: c.y + y + x * tilt });
  const list = [
    [at(-w / 2, -d / 2), at(w / 2, d / 2)],
    [at(w / 2, -d / 2), at(-w / 2, d / 2)],
  ].map((bar) => (h.r() < 0.3 ? bar.reverse() : bar));
  if (h.r() < 0.5) list.reverse();
  return list.map((bar) => draw(h, bar));
};
const zigzag = (h: Hand, c: Pt, w: number, d: number): Stroke => {
  const n = Math.round(between(h.r, 6, 13));
  const lying = h.r() < 0.4;
  return draw(
    h,
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n - 0.5;
      const side = i % 2 === 0 ? -0.5 : 0.5;
      return lying ? { x: c.x + side * w, y: c.y + t * d } : { x: c.x + t * w, y: c.y + side * d };
    }),
  );
};

/** Lugar de un muro lejos de esquinas, vanos y piezas. */
const wallSpots: Record<Fixture["name"], Array<{ id: string; at: Pt; state: string }>> = {
  simple: [
    { id: "w1", at: { x: 900, y: -75 }, state: "existing" },
    { id: "w2", at: { x: 5075, y: 3000 }, state: "existing" },
    { id: "w3", at: { x: 3200, y: 4075 }, state: "existing" },
    { id: "w4", at: { x: -75, y: 2000 }, state: "existing" },
  ],
  ell: [
    { id: "w2", at: { x: 6075, y: 1500 }, state: "existing" },
    { id: "w5", at: { x: 1800, y: 4575 }, state: "existing" },
    { id: "w7", at: { x: 3575, y: 420 }, state: "new" },
    { id: "w4", at: { x: 3575, y: 3700 }, state: "existing" },
  ],
};
const removal = (spot: { id: string; state: string }) =>
  spot.state === "existing"
    ? { verb: "set_state", id: spot.id, state: "demolish" }
    : { verb: "delete", id: spot.id };

const commandIs =
  (expected: unknown) =>
  (readings: InkReading[]): boolean => {
    const result = one(readings);
    return result?.kind === "command" && same(result.command, expected);
  };
const never = (): boolean => false;

/** Punta en uno, dos o tres trazos. */
function arrow(h: Hand, path: Pt[], angleDeg: number): Stroke[] {
  const tip = path.at(-1) as Pt;
  const arm = mm(h, between(h.r, 16, 34));
  const [a, b] = headOf(tip, angleDeg + between(h.r, -8, 8), arm, between(h.r, 24, 42));
  const way = h.r();
  if (way < 0.25) return [draw(h, [...path, a, tip, b], { sharp: true })];
  if (way < 0.75) return [draw(h, path), draw(h, [a, tip, b], { sharp: true })];
  return [draw(h, path), draw(h, [tip, a]), draw(h, [tip, b])];
}
const straightArrow = (h: Hand, from: Pt, to: Pt): Stroke[] => {
  const bend = between(h.r, -0.1, 0.1);
  const middle = {
    x: (from.x + to.x) / 2 - (to.y - from.y) * bend,
    y: (from.y + to.y) / 2 + (to.x - from.x) * bend,
  };
  const angle = (Math.atan2(to.y - middle.y, to.x - middle.x) * 180) / Math.PI;
  return arrow(h, [from, middle, to], angle);
};

/** Destinos lejos de todo, con lugar para la pieza. */
const freeSpots: Record<Fixture["name"], Pt[]> = {
  simple: [
    { x: 2300, y: 2300 },
    { x: 1400, y: 2700 },
    { x: 3300, y: 2900 },
  ],
  ell: [
    { x: 4800, y: 1500 },
    { x: 4700, y: 1900 },
    { x: 1500, y: 1500 },
  ],
};
const start = (h: Hand, item: PlanDoc["equipment"][string]): Pt => {
  const box = boxOf(item);
  return {
    x: box.x + between(h.r, -0.25, 0.25) * box.w,
    y: box.y + between(h.r, -0.25, 0.25) * box.d,
  };
};
const moved =
  (h: Hand, id: string, to: Pt) =>
  (readings: InkReading[]): boolean => {
    const result = one(readings);
    if (result?.kind !== "command" || result.command.verb !== "snap_to") return false;
    const { target } = result.command;
    return (
      result.command.id === id &&
      target.kind === "point" &&
      Math.hypot(target.at.x - to.x, target.at.y - to.y) * h.pxPerMm < glass(5)
    );
  };
const toPoint = (h: Hand, f: Fixture): { from: Pt; tip: Pt; end: Pt; id: string } => {
  const item = lone(f);
  const from = start(h, item);
  const spot = pick(h.r, freeSpots[f.name]);
  const tip = { x: spot.x + between(h.r, -150, 150), y: spot.y + between(h.r, -150, 150) };
  const end = { x: item.position.x + tip.x - from.x, y: item.position.y + tip.y - from.y };
  return { from, tip, end, id: item.id };
};

const walled =
  (h: Hand, a: Pt, b: Pt, options: { bothFixed: boolean }) =>
  (readings: InkReading[]): boolean => {
    const result = one(readings);
    if (result?.kind !== "command" || result.command.verb !== "raw") return false;
    const op = result.command.ops[0];
    if (op?.op !== "wall.add" || result.command.ops.length !== 1) return false;
    const near = (p: Pt, q: Pt): boolean =>
      Math.hypot(p.x - q.x, p.y - q.y) * h.pxPerMm < glass(options.bothFixed ? 3.5 : 5);
    return (near(op.a, a) && near(op.b, b)) || (near(op.a, b) && near(op.b, a));
  };

const emptySpot: Record<Fixture["name"], Pt> = {
  simple: { x: 1900, y: 2600 },
  ell: { x: 1600, y: 1700 },
};

const WORDS = [
  "horno",
  "meson",
  "ventana",
  "15",
  "90",
  "120",
  "cenefa",
  "mas",
  "aca",
  "270",
  "no",
  "vano",
];

export const GESTURES: Record<string, Gesture> = {
  "cruz en una pieza": (h, f) => {
    const box = boxOf(lone(f));
    const w = Math.max(mm(h, 38), Math.min(mm(h, 230), box.w * between(h.r, 0.5, 1.1)));
    const d = Math.max(mm(h, 34), Math.min(mm(h, 200), box.d * between(h.r, 0.6, 1.1)));
    const c = {
      x: box.x + between(h.r, -0.1, 0.1) * box.w,
      y: box.y + between(h.r, -0.1, 0.1) * box.d,
    };
    return {
      strokes: bars(h, c, w, d),
      right: commandIs({ verb: "delete", id: "e1" }),
      about: "e1",
    };
  },
  "cruz en un muro": (h, f) => {
    const spot = pick(h.r, wallSpots[f.name]);
    const size = mm(h, between(h.r, 32, 64));
    return {
      strokes: bars(h, spot.at, size, size * between(h.r, 0.8, 1.2)),
      right: commandIs(removal(spot)),
      about: spot.id,
    };
  },
  "cruz en una puerta o ventana": (h, f) => {
    const spot = pick(
      h.r,
      f.name === "simple"
        ? [
            { id: "p1", x: 950, y: 4075, lying: true, width: 900 },
            { id: "v1", x: 2500, y: -75, lying: true, width: 1500 },
          ]
        : [
            { id: "p1", x: -75, y: 3575, lying: false, width: 900 },
            { id: "p2", x: 3575, y: 1425, lying: false, width: 1000 },
          ],
    );
    const long = Math.min(spot.width * between(h.r, 0.5, 1), mm(h, 160));
    const short = Math.max(mm(h, 30), long * between(h.r, 0.5, 0.9));
    return {
      strokes: bars(h, spot, spot.lying ? long : short, spot.lying ? short : long),
      right: commandIs({ verb: "delete", id: spot.id }),
      about: spot.id,
    };
  },
  "tachado de una pieza": (h, f) => {
    const box = boxOf(lone(f));
    return {
      strokes: [zigzag(h, box, box.w * between(h.r, 0.7, 1.1), box.d * between(h.r, 0.75, 1.15))],
      right: commandIs({ verb: "delete", id: "e1" }),
      about: "e1",
    };
  },
  "tachado de un muro": (h, f) => {
    const spot = pick(h.r, wallSpots[f.name]);
    const lying = ["w1", "w3", "w5"].includes(spot.id);
    const long = mm(h, between(h.r, 45, 90));
    const across = 150 * between(h.r, 1, 1.3) + mm(h, between(h.r, 14, 26));
    return {
      strokes: [zigzag(h, spot.at, lying ? long : across, lying ? across : long)],
      right: commandIs(removal(spot)),
      about: spot.id,
    };
  },
  "círculo alrededor": (h, f) => {
    const target = pick(h.r, f.name === "simple" ? ["e1", "e2+e3"] : ["e1", "k1"]);
    const box =
      target === "k1"
        ? { x: 2200, y: 3400, w: 300, d: 300 }
        : boxOf(target === "e1" ? lone(f) : (f.doc.equipment["e3"] as never));
    const grow = between(h.r, 1.45, 1.7);
    const path = arc(
      box,
      (box.w / 2) * grow + mm(h, 6),
      (box.d / 2) * grow + mm(h, 6),
      between(h.r, 0, 360),
      between(h.r, 335, 395) * (h.r() < 0.5 ? 1 : -1),
    );
    const ids = target.split("+");
    return {
      strokes: [draw(h, path)],
      right: (readings) => {
        const result = one(readings);
        return result?.kind === "select" && same([...result.ids].sort(), ids);
      },
      about: target,
    };
  },
  "flecha a un punto": (h, f) => {
    const { from, tip, end, id } = toPoint(h, f);
    return { strokes: straightArrow(h, from, tip), right: moved(h, id, end), about: id };
  },
  "línea sin punta desde una pieza": (h, f) => {
    const { from, tip, end, id } = toPoint(h, f);
    return { strokes: [draw(h, [from, tip])], right: moved(h, id, end), about: id };
  },
  "flecha a un muro": (h, f) => {
    const spot = pick(
      h.r,
      f.name === "simple"
        ? [
            { id: "w3", at: { x: 2700, y: 3990 } },
            { id: "w4", at: { x: 15, y: 2100 } },
          ]
        : [{ id: "w3", at: { x: 4900, y: 2690 } }],
    );
    const off = mm(h, between(h.r, -4, 6));
    const tip =
      spot.id === "w4"
        ? { x: spot.at.x + off, y: spot.at.y }
        : { x: spot.at.x, y: spot.at.y - off };
    return {
      strokes: straightArrow(h, start(h, lone(f)), tip),
      right: commandIs({
        verb: "snap_to",
        id: "e1",
        target: { kind: "wall", wall_id: spot.id },
      }),
      about: spot.id,
    };
  },
  "flecha a una esquina": (h, f) => {
    const spot = pick(
      h.r,
      f.name === "simple"
        ? [
            { ids: ["w3", "w4"], at: { x: 0, y: 4000 }, in: { x: 1, y: -1 } },
            { ids: ["w2", "w3"], at: { x: 5000, y: 4000 }, in: { x: -1, y: -1 } },
          ]
        : [{ ids: ["w2", "w3"], at: { x: 6000, y: 2700 }, in: { x: -1, y: -1 } }],
    );
    const off = mm(h, between(h.r, 1, 9));
    const tip = { x: spot.at.x + spot.in.x * off, y: spot.at.y + spot.in.y * off };
    return {
      strokes: straightArrow(h, start(h, lone(f)), tip),
      right: commandIs({
        verb: "snap_to",
        id: "e1",
        target: { kind: "corner", wall_a: spot.ids[0], wall_b: spot.ids[1] },
      }),
      about: spot.ids.join("+"),
    };
  },
  "flecha curva": (h, f) => {
    const box = boxOf(lone(f));
    const sweep = between(h.r, 170, 285) * (h.r() < 0.5 ? 1 : -1);
    const from = between(h.r, 0, 360);
    const grow = between(h.r, 0.75, 1.1);
    const radius = { x: (box.w / 2) * grow, y: (box.w / 2) * grow * between(h.r, 0.75, 1) };
    const path = arc(box, radius.x, radius.y, from, sweep);
    const end = ((from + sweep) * Math.PI) / 180;
    const sign = Math.sign(sweep);
    const angle =
      (Math.atan2(sign * radius.y * Math.cos(end), -sign * radius.x * Math.sin(end)) * 180) /
      Math.PI;
    return {
      strokes: arrow(h, path, angle),
      right: commandIs({ verb: "rotate", id: "e1", by_deg: sweep > 0 ? 90 : -90 }),
      about: `e1 ${sweep > 0 ? "horario" : "antihorario"}`,
    };
  },
  "muro entre dos muros": (h, f) => {
    const spots: Array<[Pt, Pt]> =
      f.name === "simple"
        ? [
            [
              { x: 3600, y: -75 },
              { x: 3600, y: 4075 },
            ],
            [
              { x: -75, y: 2650 },
              { x: 5075, y: 2650 },
            ],
          ]
        : [
            [
              { x: 2850, y: -75 },
              { x: 2850, y: 4575 },
            ],
            [
              { x: 3575, y: 2320 },
              { x: 6075, y: 2320 },
            ],
          ];
    const [a, b] = pick(h.r, spots);
    const upright = a.x === b.x;
    const shift = between(h.r, -120, 120);
    const at = (p: Pt, sign: number): Pt => {
      const end = 75 + mm(h, between(h.r, -7, 7));
      return upright
        ? { x: p.x + shift, y: p.y + sign * end }
        : { x: p.x + sign * end, y: p.y + shift };
    };
    const goal = (p: Pt): Pt => (upright ? { x: p.x + shift, y: p.y } : { x: p.x, y: p.y + shift });
    return {
      strokes: [draw(h, [at(a, 1), at(b, -1)])],
      right: walled(h, goal(a), goal(b), { bothFixed: true }),
      about: upright ? "vertical" : "horizontal",
    };
  },
  "muro desde un muro": (h, f) => {
    const [a, b]: [Pt, Pt] =
      f.name === "simple"
        ? [
            { x: -75, y: 2300 },
            { x: between(h.r, 1500, 2600), y: 2300 },
          ]
        : [
            { x: 2700, y: 4575 },
            { x: 2700, y: between(h.r, 2600, 3300) },
          ];
    const end = 75 + mm(h, between(h.r, -7, 7));
    const from = a.y === b.y ? { x: a.x + end, y: a.y } : { x: a.x, y: a.y - end };
    return {
      strokes: [draw(h, [from, b])],
      right: walled(h, a, b, { bothFixed: false }),
      about: "un lado libre",
    };
  },
  "dos rayas en un muro": (h, f) => {
    const spot = pick(
      h.r,
      wallSpots[f.name].filter((s) => !(f.name === "ell" && s.id === "w7")),
    );
    const lying = ["w1", "w3", "w5"].includes(spot.id);
    const width = between(h.r, 700, 1000);
    const tick = (at: number): Stroke => {
      const reach = 75 + mm(h, between(h.r, 9, 18));
      const lean = mm(h, between(h.r, -4, 4));
      const p = lying ? { x: spot.at.x + at, y: spot.at.y } : { x: spot.at.x, y: spot.at.y + at };
      return draw(
        h,
        lying
          ? [
              { x: p.x - lean, y: p.y - reach },
              { x: p.x + lean, y: p.y + reach },
            ]
          : [
              { x: p.x - reach, y: p.y - lean },
              { x: p.x + reach, y: p.y + lean },
            ],
      );
    };
    return {
      strokes: [tick(-width / 2), tick(width / 2)],
      right: (readings) => {
        const result = one(readings);
        const command = result?.kind === "ask" ? result.options[0]?.command : undefined;
        const op = command?.verb === "raw" ? command.ops[0] : undefined;
        return op?.op === "opening.add" && op.wall_id === spot.id;
      },
      about: spot.id,
    };
  },
  "rectángulo en lo vacío": (h, f) => {
    const spot = emptySpot[f.name];
    const w = between(h.r, 600, 1500);
    const d = between(h.r, 500, 800);
    const x0 = spot.x - w / 2;
    const y0 = spot.y - d / 2;
    const c = [
      { x: x0, y: y0 },
      { x: x0 + w, y: y0 },
      { x: x0 + w, y: y0 + d },
      { x: x0, y: y0 + d },
    ] as const;
    const strokes =
      h.r() < 0.7 ? [draw(h, [...c, c[0]])] : c.map((p, i) => draw(h, [p, c[(i + 1) % 4] as Pt]));
    return {
      strokes,
      right: (readings) => {
        const result = one(readings);
        return result?.kind === "ask" && result.place !== undefined;
      },
      about: strokes.length === 1 ? "un trazo" : "cuatro trazos",
    };
  },
  // Desde aquí, marcas que no son una orden: cualquier orden es una equivocación.
  "cruz sobre dos piezas superpuestas": (h, f) => {
    const item = f.doc.equipment["e2"];
    if (!item) return null;
    const c = { x: item.position.x - between(h.r, 0, 80), y: item.position.y };
    const size = Math.max(mm(h, 40), between(h.r, 500, 900));
    return { strokes: bars(h, c, size, size), right: never, about: "e2 y e3" };
  },
  "cruz en lo vacío": (h, f) => {
    const size = mm(h, between(h.r, 30, 70));
    return { strokes: bars(h, emptySpot[f.name], size, size), right: never, about: "" };
  },
  "palabra o número": (h, f) => {
    const word = pick(h.r, WORDS);
    const size = mm(h, between(h.r, 20, 38));
    const joined = h.r() < 0.45;
    const box = boxOf(lone(f));
    const wall = pick(h.r, wallSpots[f.name]).at;
    const at = pick(h.r, [
      emptySpot[f.name],
      { x: box.x - box.w * 0.4, y: box.y - size / 2 },
      { x: wall.x + between(h.r, -150, 150), y: wall.y + between(h.r, -300, 100) },
    ]);
    return { strokes: write(h, word, at, size, joined), right: never, about: word };
  },
  "flecha con una medida al lado": (h, f) => {
    const { from, tip } = toPoint(h, f);
    const strokes = straightArrow(h, from, tip);
    const middle = {
      x: (from.x + tip.x) / 2 + mm(h, between(h.r, 14, 50)),
      y: (from.y + tip.y) / 2,
    };
    return {
      strokes: [
        ...strokes,
        ...write(h, pick(h.r, ["20", "50", "15", "90"]), middle, mm(h, 26), false),
      ],
      right: never,
      about: "",
    };
  },
  "cota con dos puntas": (h, f) => {
    const spot = emptySpot[f.name];
    const w = Math.max(mm(h, 70), 1200);
    const a = { x: spot.x - w / 2, y: spot.y };
    const b = { x: spot.x + w / 2, y: spot.y };
    const arm = mm(h, 18);
    const [p, q] = headOf(a, 180, arm);
    const [s, t] = headOf(b, 0, arm);
    return {
      strokes: [
        draw(h, [a, b]),
        draw(h, [p, a, q], { sharp: true }),
        draw(h, [s, b, t], { sharp: true }),
      ],
      right: never,
      about: "",
    };
  },
  "visto bueno sobre una pieza": (h, f) => {
    const box = boxOf(lone(f));
    const k = mm(h, between(h.r, 14, 24));
    return {
      strokes: [
        draw(
          h,
          [
            { x: box.x - k, y: box.y },
            { x: box.x - k * 0.3, y: box.y + k },
            { x: box.x + k * 1.4, y: box.y - k * 1.3 },
          ],
          { sharp: true },
        ),
      ],
      right: never,
      about: "",
    };
  },
  "primera raya de una cruz lenta": (h, f) => {
    const box = boxOf(lone(f));
    const k = between(h.r, 0.4, 0.65);
    const way = h.r() < 0.5 ? 1 : -1;
    return {
      strokes: [
        draw(h, [
          { x: box.x - box.w * k * way, y: box.y - box.d * k },
          { x: box.x + box.w * k * way, y: box.y + box.d * k },
        ]),
      ],
      right: never,
      about: "",
    };
  },
  "línea de cota junto a un muro": (h, f) => {
    const y = 0 + mm(h, between(h.r, 9, 18));
    const x = f.name === "simple" ? 100 : 100;
    const long = f.name === "simple" ? 1500 : 3200;
    return {
      strokes: [
        draw(h, [
          { x, y },
          { x: x + long, y },
        ]),
      ],
      right: never,
      about: "",
    };
  },
  "círculo repasado": (h, f) => {
    const box = boxOf(lone(f));
    const path = arc(box, box.w * 0.75, box.d * 0.85, between(h.r, 0, 360), between(h.r, 640, 800));
    return { strokes: [draw(h, path)], right: never, about: "" };
  },
  "línea guía con un nombre": (h, f) => {
    const { from, tip } = toPoint(h, f);
    return {
      strokes: [
        draw(h, [from, tip]),
        ...write(h, pick(h.r, WORDS), { x: tip.x + mm(h, 8), y: tip.y }, mm(h, 26), h.r() < 0.5),
      ],
      right: never,
      about: "",
    };
  },
  "subrayado corto": (h, f) => {
    const spot = emptySpot[f.name];
    const w = mm(h, between(h.r, 20, 45));
    return { strokes: [draw(h, [spot, { x: spot.x + w, y: spot.y }])], right: never, about: "" };
  },
  "rayones de prueba en lo vacío": (h, f) => {
    const size = mm(h, between(h.r, 40, 90));
    return { strokes: [zigzag(h, emptySpot[f.name], size, size)], right: never, about: "" };
  },
};
