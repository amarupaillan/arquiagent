import { boundsOf, type Stroke } from "./strokes";

/** Lado más largo de la imagen que se le manda a la IA. */
export const SNAPSHOT_MAX_PX = 1000;
/** Lo mínimo que se muestra, para que una marca chica se vea con lo que tiene alrededor. */
const MIN_SPAN_MM = 1600;

export interface Frame {
  /** Recorte del plano, mm. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Tamaño de la imagen, px. */
  width: number;
  height: number;
}

/** Recorte alrededor de la tinta, con aire para reconocer qué hay al lado. */
export function snapshotFrame(strokes: readonly Stroke[], pxPerMm: number): Frame {
  const box = boundsOf(strokes);
  const known = Number.isFinite(box.min_x) && Number.isFinite(box.min_y);
  const around = known ? box : { min_x: 0, min_y: 0, max_x: 0, max_y: 0 };
  const span = Math.max(around.max_x - around.min_x, around.max_y - around.min_y);
  const pad = Math.max(800, span * 0.35);
  const grow = (from: number, to: number): [number, number] => {
    const size = Math.max(MIN_SPAN_MM, to - from + 2 * pad);
    return [Math.round((from + to - size) / 2), Math.round(size)];
  };
  const [x, w] = grow(around.min_x, around.max_x);
  const [y, h] = grow(around.min_y, around.max_y);
  // Al doble de como se ve en la pantalla: suficiente para leer un número escrito a mano.
  const scale = Math.min(SNAPSHOT_MAX_PX / Math.max(w, h), Math.max(pxPerMm * 2, 0.05));
  const px = (mm: number): number => Math.min(SNAPSHOT_MAX_PX, Math.max(1, Math.round(mm * scale)));
  return { x, y, w, h, width: px(w), height: px(h) };
}

export interface SnapshotInput {
  /** Contenido del SVG del plano, sin la etiqueta `<svg>`. Lo entrega `XMLSerializer`. */
  plan: string;
  strokes: readonly Stroke[];
  pxPerMm: number;
  /** Variables CSS que usa el plano, ya resueltas: una imagen no ve los estilos de la página. */
  colours: Readonly<Record<string, string>>;
}

/** Color CSS simple. Lo que no lo parece se bota: el valor queda dentro de un atributo. */
const PLAIN_VALUE = /^[#(),.%/ a-zA-Z0-9-]{1,80}$/;
const VARIABLE = /^--[a-z0-9-]{1,40}$/;

/** El plano con la tinta encima, recortado, como un SVG que se entiende solo. */
export function toSnapshotSvg({ plan, strokes, pxPerMm, colours }: SnapshotInput): string {
  const frame = snapshotFrame(strokes, pxPerMm);
  const style = Object.entries(colours)
    .filter(([name, value]) => VARIABLE.test(name) && PLAIN_VALUE.test(value.trim()))
    .map(([name, value]) => `${name}:${value.trim()}`)
    .join(";");
  const width = (frame.w / frame.width) * 3.5;
  const ink = strokes
    .map((stroke) => {
      const points = stroke.points
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)
        .join(" ");
      return `<polyline points="${points}"/>`;
    })
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" ` +
    `viewBox="${frame.x} ${frame.y} ${frame.w} ${frame.h}" style="${style}" ` +
    `font-family="sans-serif" font-weight="500">` +
    `<rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" fill="#ffffff"/>` +
    `${plan}<g fill="none" stroke="var(--redline, #b3372b)" stroke-width="${width.toFixed(1)}" ` +
    `stroke-linecap="round" stroke-linejoin="round">${ink}</g></svg>`
  );
}
