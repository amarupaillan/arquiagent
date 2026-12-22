import {
  forward,
  type OpeningSpec,
  outerWalls,
  SIDE,
  type SketchSpec,
  type Written,
  type Xy,
} from "./spec.ts";

/** Dibuja un croquis como lo haría una persona apurada. Mismo croquis, mismo dibujo: el azar tiene semilla. */
export const PAPER = { w: 1500, h: 1120 } as const;

type Rng = () => number;

export function seeded(text: string): Rng {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cifras trazadas con lápiz en una caja de 10 x 16, como se escriben en Chile (7 con raya, 1 con bandera). */
const DIGITS: Record<string, string[]> = {
  "0": ["5,0 1,4 1,11 5,16 9,11 9,4 5,0"],
  "1": ["2,4 6,0 6,16"],
  "2": ["1,4 4,0 8,2 8,6 1,16 9,15"],
  "3": ["1,1 8,1 4,7 8,9 8,13 4,16 1,14"],
  "4": ["6,0 1,10 9,10", "7,5 7,16"],
  "5": ["8,0 2,0 2,7 6,6 9,10 7,15 1,15"],
  "6": ["8,0 3,6 1,11 4,16 8,13 7,9 2,10"],
  "7": ["1,1 9,0 4,16", "3,8 8,8"],
  "8": ["8,3 5,0 2,3 8,11 5,16 2,12 8,3"],
  "9": ["8,5 5,8 2,5 4,1 8,2 8,8 6,16"],
  ",": ["3,14 2,19"],
  ".": ["3,15 3.6,15.6"],
  x: ["1,7 8,15", "8,7 1,15"],
};

const FONTS = ["Bradley Hand", "Noteworthy", "Marker Felt", "Chalkboard SE"];
const INKS = ["#23366f", "#2b2b30", "#4a4a50", "#1f2f5c"];

export function drawSketch(spec: SketchSpec, rough = 1, seed = ""): string {
  const rng = seeded(spec.id + seed);
  const wobble = (size: number): number => (rng() + rng() - 1) * size * rough;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)] as T;
  const ink = pick(INKS);
  const font = pick(FONTS);
  const penDigits = rng() < 0.6;
  const doubleWalls = rng() < 0.55;
  const thick = 2.6 + rng() * 1.2;
  const out: string[] = [];

  // Fuera de escala: cada eje se estira distinto y con una curva suave que nunca se devuelve.
  const width = Math.max(...spec.room.map(([x]) => x));
  const depth = Math.max(...spec.room.map(([, y]) => y));
  const area = { x: 270, y: 215, w: PAPER.w - 540, h: PAPER.h - 430 };
  const squash = 0.82 + rng() * 0.36;
  const kx = Math.min(area.w / width, (area.h / depth) * squash);
  const ky = Math.min(area.h / depth, area.w / width / squash);
  const bend = [rng() * 6, rng() * 6] as const;
  const stretch = (t: number, phase: number): number =>
    t + 0.035 * (Math.sin(5 * t + phase) - Math.sin(phase));
  const left = area.x + (area.w - width * kx) / 2;
  const top = area.y + (area.h - depth * ky) / 2;
  const at = ([x, y]: Xy): Xy => [
    left + stretch(x / width, bend[0]) * width * kx,
    top + stretch(y / depth, bend[1]) * depth * ky,
  ];

  const stroke = (points: Xy[], weight = thick, extra = ""): void => {
    const [first, ...rest] = points;
    if (!first) return;
    let path = `M${first[0].toFixed(1)} ${first[1].toFixed(1)}`;
    let previous = first;
    for (const next of rest) {
      const middle: Xy = [(previous[0] + next[0]) / 2, (previous[1] + next[1]) / 2];
      path += ` Q${previous[0].toFixed(1)} ${previous[1].toFixed(1)} ${middle[0].toFixed(1)} ${middle[1].toFixed(1)}`;
      previous = next;
    }
    path += ` L${previous[0].toFixed(1)} ${previous[1].toFixed(1)}`;
    out.push(
      `<path d="${path}" fill="none" stroke="${ink}" stroke-width="${weight.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`,
    );
  };
  /** Línea a mano: tiembla, se va un poco de lado y se pasa en las puntas. */
  const line = (a: Xy, b: Xy, over = 0, weight = thick, shake = 1): void => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: Xy = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const from = -over * (0.3 + rng());
    const to = length + over * (0.3 + rng());
    const steps = Math.max(2, Math.round((to - from) / 38));
    const bow = wobble(Math.min(6, length / 70)) * shake;
    const points: Xy[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const s = from + ((to - from) * i) / steps;
      const side = Math.sin((Math.PI * i) / steps) * bow + wobble(1.7) * shake;
      points.push([a[0] + u[0] * s - u[1] * side, a[1] + u[1] * s + u[0] * side]);
    }
    stroke(points, weight);
  };

  /** Texto centrado en un punto, letra por letra. */
  const write = (text: string, center: Xy, size: number, turn = 0): void => {
    const advance = (char: string): number =>
      /[.,]/.test(char)
        ? 0.3
        : char === " "
          ? 0.35
          : /[A-ZÑÓ]/.test(char)
            ? 0.68
            : /m/.test(char)
              ? 0.8
              : 0.55;
    const total = [...text].reduce((sum, char) => sum + advance(char) * size, 0);
    out.push(
      `<g transform="translate(${center[0].toFixed(1)} ${center[1].toFixed(1)}) rotate(${(turn + wobble(8)).toFixed(1)})">`,
    );
    let x = -total / 2;
    for (const char of text) {
      const y = wobble(size * 0.16);
      const grow = 1 + wobble(0.26);
      const shape = DIGITS[char];
      if (penDigits && shape) {
        const k = (size * 0.78 * grow) / 16;
        for (const part of shape) {
          const points = part.split(" ").map((pair): Xy => {
            const [px, py] = pair.split(",").map(Number) as [number, number];
            return [x + (px + wobble(1.6)) * k, y - size * 0.4 + (py + wobble(1.6)) * k];
          });
          stroke(points, 2.4);
        }
      } else if (char !== " ") {
        const safe = char === "&" ? "&amp;" : char;
        out.push(
          `<text x="0" y="0" transform="translate(${x.toFixed(1)} ${(y + size * 0.35).toFixed(1)}) rotate(${wobble(15).toFixed(1)}) scale(${grow.toFixed(2)})" font-family="${font}" font-size="${size}" fill="${ink}">${safe}</text>`,
        );
      }
      x += advance(char) * size;
    }
    out.push("</g>");
  };

  const number = (item: Written, center: Xy, turn = 0): void => {
    const size = 37 + rng() * 5;
    if (item.was) {
      // Lo tachado queda al lado del bueno, con dos o tres rayas encima.
      const along: Xy = turn ? [0, 1] : [1, 0];
      const old: Xy = [center[0] - along[0] * 48, center[1] - along[1] * 48];
      write(item.was, old, size, turn);
      for (let i = 0; i < 3; i += 1) {
        const dy = -9 + i * 9;
        line(
          turn ? [old[0] + dy, old[1] - 42] : [old[0] - 42, old[1] + dy],
          turn ? [old[0] + dy + 6, old[1] + 42] : [old[0] + 42, old[1] + dy - 6],
          4,
          2.8,
        );
      }
      write(item.text, [center[0] + along[0] * 52, center[1] + along[1] * 52], size, turn);
      return;
    }
    write(item.text, center, size, turn);
    if (item.smudged) {
      // Café derramado y un rayón: no se distingue ninguna cifra.
      out.push(
        `<ellipse cx="${center[0]}" cy="${center[1]}" rx="66" ry="36" fill="#5b4632" opacity="0.93" filter="url(#blot)"/>`,
      );
      const points: Xy[] = [];
      for (let i = 0; i <= 26; i += 1) {
        points.push([
          center[0] - 52 + i * 4 + wobble(6),
          center[1] + (i % 2 ? 22 : -22) + wobble(8),
        ]);
      }
      stroke(points, 5);
    }
  };

  // ——— Muros y vanos
  const gap = doubleWalls ? 7 : 0;
  const drawWall = (a: Xy, b: Xy, start: Xy, openings: OpeningSpec[], demolish: boolean): void => {
    const dir: Xy = [b[0] - a[0], b[1] - a[1]];
    const size = Math.hypot(...dir);
    const u: Xy = [dir[0] / size, dir[1] / size];
    const s0 = (start[0] - a[0]) * u[0] + (start[1] - a[1]) * u[1];
    const p = (s: number): Xy => at([a[0] + u[0] * s, a[1] + u[1] * s]);
    const cuts = openings.map((o) => ({
      o,
      from: p(s0 + o.at),
      to: p(s0 + o.at + o.width),
      s: s0 + o.at,
    }));
    cuts.sort((m, q) => m.s - q.s);
    const pa = at(a);
    const pb = at(b);
    const length = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    const v: Xy = [(pb[0] - pa[0]) / length, (pb[1] - pa[1]) / length];
    const normal: Xy = [-v[1], v[0]];
    const off = ([x, y]: Xy, d: number): Xy => [x + normal[0] * d, y + normal[1] * d];
    let from = pa;
    const ends: [Xy, Xy][] = [];
    for (const cut of cuts) {
      ends.push([from, cut.from]);
      from = cut.to;
    }
    ends.push([from, pb]);
    for (const [index, [x, y]] of ends.entries()) {
      const over = index === 0 || index === ends.length - 1 ? 9 : 2;
      for (const d of gap ? [-gap, gap] : [0])
        line(off(x, d), off(y, d), over, gap ? thick : thick * 1.7);
    }
    for (const { o, from: f, to: t } of cuts) {
      for (const jamb of [f, t]) line(off(jamb, -11), off(jamb, 11), 2);
      const w = Math.hypot(t[0] - f[0], t[1] - f[1]);
      if (o.type === "window") {
        // En un muro de dos líneas el vidrio va al medio: sin esa raya parece muro.
        for (const d of gap ? [-gap, 0, gap] : [-5, 5]) line(off(f, d), off(t, d), 1, thick * 0.8);
      } else if (o.type === "door" && o.opens) {
        const to = SIDE[o.opens];
        const side = normal[0] * to[0] + normal[1] * to[1] > 0 ? 1 : -1;
        const hinge = o.hinge === "end" ? t : f;
        const free = o.hinge === "end" ? f : t;
        const tip = off(hinge, side * w * (0.95 + wobble(0.08)));
        line(hinge, tip, 3);
        const arc: Xy[] = [];
        for (let i = 0; i <= 9; i += 1) {
          const angle = (Math.PI / 2) * (i / 9);
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          arc.push([
            hinge[0] + (tip[0] - hinge[0]) * c + (free[0] - hinge[0]) * s + wobble(2),
            hinge[1] + (tip[1] - hinge[1]) * c + (free[1] - hinge[1]) * s + wobble(2),
          ]);
        }
        stroke(arc, thick * 0.75);
      }
    }
    if (demolish) {
      for (const s of [0.2, 0.42, 0.64, 0.86]) {
        const c: Xy = [pa[0] + v[0] * length * s, pa[1] + v[1] * length * s];
        line([c[0] - 17, c[1] - 17], [c[0] + 17, c[1] + 17], 4);
        line([c[0] + 17, c[1] - 17], [c[0] - 17, c[1] + 17], 4);
      }
    }
  };
  outerWalls(spec).forEach((wall, side) => {
    const own = (spec.openings ?? []).filter((opening) => opening.side === side);
    drawWall(wall.a, wall.b, wall.start, own, false);
  });
  for (const wall of spec.inner ?? []) {
    const size = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]);
    const half = (spec.thickness ?? 150) / 2;
    const start: Xy = [
      wall.a[0] + ((wall.b[0] - wall.a[0]) / size) * half,
      wall.a[1] + ((wall.b[1] - wall.a[1]) / size) * half,
    ];
    drawWall(wall.a, wall.b, start, wall.openings ?? [], wall.kind === "demolish");
  }

  // ——— Piezas
  const rect = (corner: Xy, w: number, d: number): [Xy, Xy, Xy, Xy] => [
    at(corner),
    at([corner[0] + w, corner[1]]),
    at([corner[0] + w, corner[1] + d]),
    at([corner[0], corner[1] + d]),
  ];
  const outline = (corners: Xy[], weight = thick): void =>
    corners.forEach((corner, i) =>
      line(corner, corners[(i + 1) % corners.length] as Xy, 4, weight),
    );
  for (const item of spec.equipment ?? []) {
    // El rectángulo se dibuja un poco separado del muro para que se vea.
    const box = rect(item.at, item.w, item.d);
    const inset = box.map(([x, y], i): Xy => [
      x + (i === 0 || i === 3 ? 9 : -4),
      y + (i < 2 ? 9 : -4),
    ]);
    outline(inset);
    const c: Xy = [(box[0][0] + box[2][0]) / 2 + 2, (box[0][1] + box[2][1]) / 2];
    const room = box[1][0] - box[0][0];
    const small = Math.min(30, (room / item.label.length) * 1.55);
    write(item.label, [c[0], c[1] - 15], small);
    if (item.size) write(item.size, [c[0], c[1] + 18], 27);
  }
  for (const item of spec.elements ?? []) {
    const box = rect(item.at, item.w, item.d);
    outline(box);
    if (item.type === "column") {
      for (let i = 1; i < 4; i += 1) {
        const k = i / 4;
        line(
          [box[0][0] + (box[1][0] - box[0][0]) * k, box[0][1]],
          [box[0][0], box[0][1] + (box[3][1] - box[0][1]) * k],
          0,
          1.8,
        );
      }
    } else {
      line(box[0], box[2], 0, 1.8);
    }
    const right = box[1][0] < PAPER.w / 2 + 120;
    const label: Xy = [
      right ? box[1][0] + 120 : box[0][0] - 130,
      item.type === "column" ? box[2][1] + 42 : (box[0][1] + box[2][1]) / 2,
    ];
    write(item.note, label, 30);
  }
  for (const item of spec.soffits ?? []) {
    const box = rect(item.at, item.w, item.d);
    const zig: Xy[] = [];
    const steps = Math.round((box[1][0] - box[0][0]) / 26);
    for (let i = 0; i <= steps; i += 1) {
      zig.push([
        box[3][0] + ((box[2][0] - box[3][0]) * i) / steps,
        box[3][1] + (i % 2 ? 7 : -7) + wobble(3),
      ]);
    }
    stroke(zig, thick * 0.8);
    write(item.note, [(box[0][0] + box[1][0]) / 2, (box[0][1] + box[3][1]) / 2 + 2], 30);
  }
  for (const name of spec.names ?? []) write(name.text, at(name.at), 40);

  // ——— Cotas
  const dimension = (a: Xy, b: Xy, item: Written, side: Xy, vertical: boolean): void => {
    line(a, b, 7, 1.8, 0.7);
    for (const tick of [a, b]) line([tick[0] - 9, tick[1] + 9], [tick[0] + 9, tick[1] - 9], 1, 2.2);
    const middle: Xy = [(a[0] + b[0]) / 2 + side[0], (a[1] + b[1]) / 2 + side[1]];
    number(item, middle, vertical ? -90 : 0);
  };
  const reach = {
    top: Math.min(...spec.room.map((p) => at(p)[1])),
    bottom: Math.max(...spec.room.map((p) => at(p)[1])),
    left: Math.min(...spec.room.map((p) => at(p)[0])),
    right: Math.max(...spec.room.map((p) => at(p)[0])),
  };
  for (const chain of spec.chains ?? []) {
    const across = chain.place === "top" || chain.place === "bottom";
    const sign = chain.place === "top" || chain.place === "left" ? -1 : 1;
    // Una puerta que abre hacia fuera ocupa la primera línea.
    const outward = (spec.openings ?? []).some(
      (o) => o.opens === "down" && chain.place === "bottom" && o.type === "door",
    );
    const away = sign * (42 + (chain.level - 1) * 72 + (outward ? 90 : 0));
    const fixed = reach[chain.place] + away;
    let s = chain.from ?? 0;
    for (const part of chain.parts) {
      const from = across ? at([s, 0])[0] : at([0, s])[1];
      const to = across ? at([s + part.mm, 0])[0] : at([0, s + part.mm])[1];
      dimension(
        across ? [from, fixed] : [fixed, from],
        across ? [to, fixed] : [fixed, to],
        part,
        across ? [0, 27 * sign] : [27 * sign, 0],
        !across,
      );
      s += part.mm;
    }
  }
  for (const dim of spec.dims ?? []) {
    const [a, b] = forward(dim.a, dim.b) ? [dim.a, dim.b] : [dim.b, dim.a];
    const vertical = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
    const shift: Xy = vertical ? [-34, 0] : [0, 34];
    const p = at(a);
    const q = at(b);
    dimension(
      [p[0] + shift[0], p[1] + shift[1]],
      [q[0] + shift[0], q[1] + shift[1]],
      dim,
      vertical ? [-26, 0] : [0, 28],
      vertical,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PAPER.w}" height="${PAPER.h}" viewBox="0 0 ${PAPER.w} ${PAPER.h}">
<defs><filter id="blot" x="-40%" y="-40%" width="180%" height="180%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="22"/><feGaussianBlur stdDeviation="1.4"/></filter>
<filter id="hand" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="2" seed="${Math.floor(rng() * 900)}"/><feDisplacementMap in="SourceGraphic" scale="7"/></filter></defs>
<g filter="url(#hand)">${out.join("\n")}</g></svg>`;
}

/** La hoja fotografiada: papel, inclinación, sombra de la mano y ruido de cámara. */
/** `hard`: letra apurada y una foto movida, oscura y tomada de lado. */
export function photoPage(spec: SketchSpec, hard = false, seed = ""): string {
  const worse = hard ? 2.2 : 1;
  const rng = seeded(`${spec.id}${seed}-foto`);
  const papers = [
    "background:#f6f3ea",
    "background:#fafaf6 repeating-linear-gradient(0deg,#0000 0 27px,#9db7d455 27px 28px),repeating-linear-gradient(90deg,#0000 0 27px,#9db7d455 27px 28px)",
    "background:#f8f6ee repeating-linear-gradient(0deg,#0000 0 37px,#8fa9c755 37px 39px)",
    "background:#eee6d3",
  ];
  const grid =
    "background-color:#f8f8f3;background-image:repeating-linear-gradient(0deg,#0000 0 27px,#9db7d466 27px 28px),repeating-linear-gradient(90deg,#0000 0 27px,#9db7d466 27px 28px)";
  const paper = [papers[0], grid, papers[2], papers[3]][Math.floor(rng() * 4)];
  const desks = ["#6b4c33", "#3d3f44", "#8a8579", "#54402f"];
  const turn = (rng() - 0.5) * 7 * worse;
  const tiltX = (rng() - 0.5) * 16 * worse;
  const tiltY = (rng() - 0.5) * 14 * worse;
  const shade = Math.floor(rng() * 360);
  const grain = Math.floor(rng() * 900);
  return `<!doctype html><meta charset="utf-8"><style>
*{margin:0}body{width:1600px;height:1200px;overflow:hidden;background:${desks[Math.floor(rng() * 4)]};perspective:2600px;position:relative}
.sheet{position:absolute;left:50px;top:40px;width:${PAPER.w}px;height:${PAPER.h}px;${paper};box-shadow:0 12px 40px #0009;transform:rotateX(${tiltX.toFixed(1)}deg) rotateY(${tiltY.toFixed(1)}deg) rotate(${turn.toFixed(1)}deg) scale(${hard ? 0.78 : 0.95});filter:blur(${hard ? 1.7 : 0.7}px)}
.shade,.noise{position:absolute;inset:0}
.shade{background:linear-gradient(${shade}deg,#0a08 0,#0000 45%),radial-gradient(circle at ${20 + rng() * 60}% ${20 + rng() * 60}%,#fff3 0,#0000 40%);mix-blend-mode:multiply;background:linear-gradient(${shade}deg,rgba(20,18,30,${hard ? 0.82 : 0.5}),rgba(0,0,0,0) 60%)}
</style><div class="sheet">${drawSketch(spec, hard ? 1.7 : 1, seed)}</div><div class="shade"></div>
<svg class="noise" width="1600" height="1200"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="${grain}"/><feColorMatrix values="0 0 0 0 0.4  0 0 0 0 0.4  0 0 0 0 0.4  0.5 0.5 0 0 -0.32"/></filter><rect width="1600" height="1200" filter="url(#n)" opacity="${hard ? 1 : 0.55}"/></svg>`;
}
