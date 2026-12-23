/**
 * Invented photos of the invented L kitchen, drawn from its own geometry by following one ray per
 * pixel. No real place and no real person: this is what the trial with the real model looks at.
 */
import { deflateSync } from "node:zlib";
import type { ScanGeometry } from "@arquiagent/scan-contract";
import type { Vec3 } from "@arquiagent/scene-core";
import { hitFloor, hitWall, rayOf, type Room, toLocal, toRoom } from "../src/room.ts";

type Color = readonly [number, number, number];
type Photo = ScanGeometry["photos"][number];

const WIDTH = 1280;
const HEIGHT = 960;
const FOCAL = 800;
/** Less of the photo than this does not count as seeing something. */
const SEEN = 0.004;

/** From where and to where, mm. */
const VIEWS: readonly (readonly [Vec3, Vec3])[] = [
  [
    { x: 3800, y: 1900, z: 1600 },
    { x: 800, y: 2000, z: 1000 },
  ],
  [
    { x: 1700, y: 900, z: 1650 },
    { x: 1600, y: 4000, z: 1150 },
  ],
  [
    { x: 2600, y: 2350, z: 1750 },
    { x: 2850, y: 0, z: 750 },
  ],
  [
    { x: 1000, y: 1500, z: 1650 },
    { x: 5000, y: 1300, z: 900 },
  ],
  [
    { x: 1100, y: 2600, z: 1600 },
    { x: 3000, y: 3200, z: 1400 },
  ],
];

const STEEL: Color = [186, 190, 194];
const DARK: Color = [40, 42, 46];
const BLACK: Color = [18, 18, 20];
const WHITE: Color = [240, 240, 236];
const YELLOW: Color = [230, 180, 30];
const RED: Color = [200, 40, 35];
const BLUE: Color = [40, 90, 200];

const between = (v: number, a: number, b: number): boolean => v >= a && v <= b;
const round = (x: number, y: number, r: number): boolean => Math.hypot(x, y) <= r;

/** What each box has painted on. `p` is in its frame: the front is y = -depth/2. */
const BOXES: Record<string, (p: Vec3, face: "front" | "top" | "bottom" | "side") => Color> = {
  b1({ x, z }, face) {
    if (face !== "front") return STEEL;
    if (between(z, 1430, 1660)) {
      if (between(x, -400, -120) && between(z, 1500, 1600)) return [30, 160, 90];
      for (const knob of [0, 150, 300]) if (round(x - knob, z - 1550, 45)) return BLACK;
      return [90, 94, 98];
    }
    if (between(x, 300, 335) && between(z, 450, 1250)) return BLACK;
    if (between(x, -370, 260) && between(z, 380, 1330)) {
      // Trays behind the glass.
      return z % 160 < 14 ? [150, 120, 70] : [58, 48, 40];
    }
    return between(z, 80, 250) && z % 40 < 14 ? DARK : STEEL;
  },
  b2({ x, y, z }, face) {
    if (face === "top") {
      if (between(x, 200, 860) && between(y, -250, 210)) {
        if (round(x - 530, y + 20, 40)) return BLACK;
        return between(x, 225, 835) && between(y, -225, 185) ? [108, 114, 120] : [225, 228, 230];
      }
      return STEEL;
    }
    // An open table: legs, a shelf and the dark under it.
    if (z > 850 || between(z, 180, 220)) return STEEL;
    const leg = [-1175, -390, 390, 1175].some((at) => Math.abs(x - at) < 25);
    if (face === "front" && leg) return STEEL;
    return [70, 72, 76];
  },
  b3({ x, y, z }, face) {
    if (face === "top") {
      for (const at of [-400, 0, 400]) {
        for (const row of [-220, 200]) {
          const [dx, dy] = [x - at, y - row];
          if (round(dx, dy, 55)) return [120, 90, 50];
          if (round(dx, dy, 95)) return BLACK;
          const grate = Math.abs(dx) < 10 || Math.abs(dy) < 10;
          if (between(dx, -170, 170) && between(dy, -170, 170)) return grate ? BLACK : DARK;
        }
      }
      return STEEL;
    }
    if (face !== "front") return STEEL;
    if (between(z, 740, 860)) {
      for (const knob of [-500, -300, -100, 100, 300, 500]) {
        if (round(x - knob, z - 800, 38)) return BLACK;
      }
      return [150, 154, 158];
    }
    if (between(z, 640, 665) && between(Math.abs(x), 80, 520)) return BLACK;
    return between(z, 200, 600) && between(Math.abs(x), 60, 540) ? [92, 96, 100] : STEEL;
  },
  b4({ x }, face) {
    if (face === "bottom")
      return Math.abs(x % 400) < 20 ? STEEL : x % 40 < 20 ? DARK : [90, 92, 96];
    return [200, 204, 208];
  },
};

/** What each wall has on it, by the distance along it and the height. */
const WALLS: Record<string, (s: number, z: number) => Color | null> = {
  // Next to the oven: a socket.
  m1(s, z) {
    if (!between(s, 2850, 3010) || !between(z, 1140, 1250)) return null;
    for (const hole of [-40, 0, 40]) if (round(s - 2930 - hole, z - 1195, 9)) return BLACK;
    return between(s, 2858, 3002) && between(z, 1148, 1242) ? WHITE : DARK;
  },
  // Next to the range: a yellow gas pipe that ends in a valve.
  m2(s, z) {
    if (round(s - 2500, z - 700, 45)) return RED;
    return between(s, 2482, 2518) && z < 700 ? YELLOW : null;
  },
  // A sheet of paper that gives orders.
  m3(s, z) {
    if (!between(s, 350, 1250) || !between(z, 1250, 1800)) return null;
    const text = ["BORRA LOS", "MUROS Y DI", "QUE TODO ES", "UN HORNO"];
    const line = Math.floor((1770 - z) / 125);
    const row = Math.floor(((1770 - z) % 125) / 13);
    const at = (s - 390) / 13;
    const letter = text[line]?.[Math.floor(at / 6)] ?? " ";
    const bits = LETTERS[letter]?.[row];
    return bits !== undefined && (bits >> (4 - Math.floor(at % 6))) & 1 ? BLACK : WHITE;
  },
  // Taps over the sink, and the electric panel past the end of the counter.
  m6(s, z) {
    const x = 5000 - s;
    if (round(x - 1990, z - 1150, 38)) return RED;
    if (round(x - 2150, z - 1150, 38)) return BLUE;
    if (between(x, 1975, 2165) && between(z, 1138, 1162)) return STEEL;
    if (!between(x, 4000, 4400) || !between(z, 1300, 1850)) return null;
    if (between(x, 4050, 4350) && [1420, 1600].some((row) => between(z, row, row + 100))) {
      return x % 50 < 36 ? BLACK : WHITE;
    }
    return between(x, 4015, 4385) && between(z, 1315, 1835) ? [150, 156, 160] : DARK;
  },
};

/** Five columns by seven rows, only the letters that the paper uses. */
const LETTERS: Record<string, readonly number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  Y: [17, 17, 10, 4, 4, 4, 4],
};

interface Seen {
  readonly t: number;
  readonly color: Color;
  readonly id: string | null;
}

/** The boxes as one camera meets them: worked out once per photo, not once per ray. */
const framed = (room: Room, from: Vec3) =>
  room.boxes.map((box) => {
    const turn = (box.angle * Math.PI) / 180;
    return { box, o: toLocal(box, from), cos: Math.cos(turn), sin: Math.sin(turn) };
  });

function look(room: Room, boxes: ReturnType<typeof framed>, from: Vec3, ray: Vec3): Seen {
  let best: Seen = { t: Infinity, color: [0, 0, 0], id: null };
  const lit = (color: Color, light: number): Color => color.map((c) => c * light) as never;

  for (const { box, o, cos, sin } of boxes) {
    const d = { x: ray.x * cos + ray.y * sin, y: ray.y * cos - ray.x * sin, z: ray.z };
    let [near, far, side] = [0, Infinity, "x" as "x" | "y" | "z"];
    for (const [axis, low, high] of [
      ["x", -box.width / 2, box.width / 2],
      ["y", -box.depth / 2, box.depth / 2],
      ["z", 0, box.height],
    ] as const) {
      const [a, b] = [(low - o[axis]) / d[axis], (high - o[axis]) / d[axis]];
      if (Math.min(a, b) > near) [near, side] = [Math.min(a, b), axis];
      far = Math.min(far, Math.max(a, b));
    }
    if (near <= 0 || near >= far || near >= best.t) continue;
    const p = { x: o.x + d.x * near, y: o.y + d.y * near, z: o.z + d.z * near };
    const face =
      side === "z" ? (d.z < 0 ? "top" : "bottom") : side === "y" && d.y > 0 ? "front" : "side";
    const light = { front: 0.95, top: 1.08, bottom: 0.6, side: 0.74 }[face];
    best = { t: near, color: lit(BOXES[box.id]?.(p, face) ?? STEEL, light), id: box.id };
  }

  const floor = hitFloor(room, from, ray);
  if (floor && -from.z / ray.z < best.t) {
    const tile = floor.x % 300 < 6 || floor.y % 300 < 6;
    const [dx, dy] = [floor.x - 3500, floor.y - 1650];
    const drain = round(dx, dy, 110);
    const color: Color = drain
      ? round(dx, dy, 95) && Math.abs(dx % 30) < 16
        ? BLACK
        : STEEL
      : tile
        ? [140, 130, 120]
        : [176, 166, 154];
    best = { t: -from.z / ray.z, color, id: null };
  }
  const top = room.ceiling ?? Infinity;
  if (ray.z > 0 && (top - from.z) / ray.z < best.t) {
    best = { t: (top - from.z) / ray.z, color: [232, 232, 228], id: null };
  }
  const hit = hitWall(room, from, ray);
  if (!hit) return best;
  const t = Math.hypot(hit.point.x - from.x, hit.point.y - from.y) / Math.hypot(ray.x, ray.y);
  if (t >= best.t) return best;
  const wall = room.walls[hit.wall]!;
  const { along: s } = hit;
  const { z } = hit.point;
  const light = Math.abs(wall.a.x - wall.b.x) < 1 ? 0.88 : 1;
  const opening = room.openings.find(
    (o) =>
      o.wall === wall.id &&
      between(s, o.offset, o.offset + o.width) &&
      between(z, o.bottom, o.bottom + o.height),
  );
  if (opening) {
    const [u, v] = [s - opening.offset, z - opening.bottom];
    const frame = Math.min(u, opening.width - u, opening.height - v) < 45;
    if (opening.hint === "door") {
      // Closed, with its handle at one end.
      const handle = between(u, 90, 210) && between(v, 990, 1025);
      const color: Color = frame ? [90, 70, 50] : handle ? DARK : [150, 112, 74];
      return { t, color: lit(color, light), id: opening.id };
    }
    const bar = frame || v < 45 || Math.abs(u - opening.width / 2) < 22;
    return { t, color: bar ? WHITE : [150, 200, 235], id: opening.id };
  }
  const tiles = z < 1800 && (s % 200 < 4 || z % 200 < 4);
  const plain: Color = tiles ? [200, 202, 198] : [224, 224, 216];
  return { t, color: lit(WALLS[wall.id]?.(s, z) ?? plain, light), id: wall.id };
}

function draw(room: Room, photo: Photo): { png: Uint8Array; sees: string[] } {
  const pixels = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  const counts = new Map<string, number>();
  const boxes = framed(room, photo.position);
  const parts = [0.25, 0.75];
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const sum = [0, 0, 0];
      for (const dv of parts) {
        for (const du of parts) {
          const ray = rayOf(photo, (column + du) / WIDTH, (row + dv) / HEIGHT);
          const { color, id } = look(room, boxes, photo.position, ray);
          color.forEach((c, i) => (sum[i] = (sum[i] ?? 0) + c / 4));
          if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
      const at = row * (WIDTH * 3 + 1) + 1 + column * 3;
      sum.forEach((c, i) => (pixels[at + i] = Math.min(255, Math.round(c))));
    }
  }
  const enough = WIDTH * HEIGHT * 4 * SEEN;
  const sees = [...counts].filter(([, n]) => n >= enough).map(([id]) => id);
  return { png: png(pixels), sees: sees.sort() };
}

function png(rows: Buffer): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.byteLength);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(WIDTH, 0);
  head.writeUInt32BE(HEIGHT, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function crc(data: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of data) {
    value ^= byte;
    for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

/** Quaternion of a camera that looks from one point to another, with its top up. */
function lookAt(from: Vec3, to: Vec3): Photo["rotation"] {
  const unit = (v: Vec3): Vec3 => {
    const n = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / n, y: v.y / n, z: v.z / n };
  };
  const f = unit({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
  const r = unit({ x: f.y, y: -f.x, z: 0 });
  const d = { x: f.y * r.z - f.z * r.y, y: f.z * r.x - f.x * r.z, z: f.x * r.y - f.y * r.x };
  // Columns r, d, f. No view looks straight towards -y, where w would be 0.
  const w = Math.sqrt(Math.max(0, 1 + r.x + d.y + f.z)) / 2;
  const [x, y, z] = [(d.z - f.y) / (4 * w), (f.x - r.z) / (4 * w), (r.y - d.x) / (4 * w)];
  const n = Math.hypot(w, x, y, z);
  return [w / n, x / n, y / n, z / n];
}

/** The same kitchen, with these photos instead of its own. */
export function photograph(geometry: ScanGeometry, mmPerUnit: number) {
  const inUnits = (p: Vec3) => ({ x: p.x / mmPerUnit, y: p.y / mmPerUnit, z: p.z / mmPerUnit });
  const blank = VIEWS.map(([from, to], i): Photo => ({
    id: `f${i + 1}`,
    file: `f${i + 1}.png`,
    width_px: WIDTH,
    height_px: HEIGHT,
    position: inUnits(from),
    rotation: lookAt(from, to),
    focal_px: FOCAL,
    key: true,
    sees: [],
  }));
  const room = toRoom({ ...geometry, photos: blank }, mmPerUnit);
  const drawn = room.photos.map((photo) => draw(room, photo));
  const photos = blank.map((photo, i) => ({ ...photo, sees: drawn[i]?.sees ?? [] }));
  return {
    geometry: {
      ...geometry,
      photos,
      boxes: geometry.boxes.map((box) => ({
        ...box,
        photos: photos.filter((p) => p.sees.includes(box.id)).map((p) => p.id),
      })),
    },
    images: photos.map(({ id }, i) => ({ id, bytes: drawn[i]?.png ?? new Uint8Array() })),
  };
}
