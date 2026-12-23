import { doorSymbol } from "./doors.ts";
import type {
  Dimension,
  Equipment,
  Note,
  Opening,
  Soffit,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";

import type { Doc } from "./doc.ts";
import { sortedIds } from "./doc.ts";
import {
  cross,
  dist,
  type Point,
  EPS,
  equipmentPolygon,
  leftNormal,
  scale,
  sub,
  unit,
  wallPolygon,
  wallSpanPolygon,
  add,
} from "./geometry.ts";
import { resolveRef } from "./refs.ts";

const MARGIN_MM = 500;
const WALL_STROKE = 12;
const LINE_STROKE = 8;
const TEXT_SIZE = 180;

/**
 * SVG del plano. Puro y determinista: el mismo documento da el mismo texto.
 * Coordenadas en mm, eje Y hacia abajo (convención SVG). Capas en orden:
 * calco, muros, vanos, cenefas, equipos, cotas, notas.
 * Sin dependencias gráficas externas.
 */
export function render(doc: Doc): string {
  const bounds = computeBounds(doc);
  const layers = [
    layer(
      "calco",
      sortedIds(doc.underlays)
        .map((id) => underlaySvg(doc.underlays[id]))
        .filter(isText),
    ),
    layer(
      "muros",
      sortedIds(doc.walls)
        .map((id) => wallSvg(doc.walls[id]))
        .filter(isText),
    ),
    layer(
      "vanos",
      sortedIds(doc.openings)
        .map((id) => openingSvg(doc, doc.openings[id]))
        .filter(isText),
    ),
    layer(
      "cenefas",
      sortedIds(doc.soffits)
        .map((id) => soffitSvg(doc.soffits[id]))
        .filter(isText),
    ),
    layer(
      "equipos",
      sortedIds(doc.equipment)
        .map((id) => equipmentSvg(doc.equipment[id]))
        .filter(isText),
    ),
    layer(
      "cotas",
      sortedIds(doc.dimensions)
        .map((id) => dimensionSvg(doc, doc.dimensions[id]))
        .filter(isText),
    ),
    layer(
      "notas",
      sortedIds(doc.notes)
        .map((id) => noteSvg(doc.notes[id]))
        .filter(isText),
    ),
  ];
  const { minX, minY, width, height } = bounds;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(minX)} ${fmt(minY)} ${fmt(width)} ${fmt(height)}" width="${fmt(width)}" height="${fmt(height)}">`,
    ...layers,
    "</svg>",
    "",
  ].join("\n");
}

function layer(name: string, items: string[]): string {
  return `<g id="${name}">${items.length > 0 ? `\n${items.join("\n")}\n` : ""}</g>`;
}

function isText(value: string | undefined): value is string {
  return value !== undefined;
}

function wallSvg(wall: Wall | undefined): string | undefined {
  if (wall === undefined) return undefined;
  const points = toPoints(wallPolygon(wall));
  if (wall.kind === "demolish") {
    return `  <polygon class="muro muro-demoler" data-id="${esc(wall.id)}" points="${points}" fill="none" stroke="#7a1f1f" stroke-width="${WALL_STROKE}" stroke-dasharray="120 80"/>`;
  }
  const fill = wall.kind === "existing" ? "#8c8c8c" : "#f2f2f2";
  return `  <polygon class="muro muro-${wall.kind}" data-id="${esc(wall.id)}" points="${points}" fill="${fill}" stroke="#1d1d1d" stroke-width="${WALL_STROKE}"/>`;
}

function openingSvg(doc: Doc, opening: Opening | undefined): string | undefined {
  if (opening === undefined) return undefined;
  const wall = doc.walls[opening.wall_id];
  if (wall === undefined) return undefined;
  const span = wallSpanPolygon(wall, opening.offset, opening.offset + opening.width);
  const gap = `  <polygon class="vano vano-${opening.type}" data-id="${esc(opening.id)}" points="${toPoints(span)}" fill="#ffffff" stroke="none"/>`;
  const u = unit(sub(wall.b, wall.a));
  const n = leftNormal(u);
  const start = add(wall.a, scale(u, opening.offset));
  const end = add(start, scale(u, opening.width));
  if (opening.type === "window") {
    const t = wall.thickness / 4;
    const l1 = `  <line class="vano-ventana" x1="${fmt(start.x + n.x * t)}" y1="${fmt(start.y + n.y * t)}" x2="${fmt(end.x + n.x * t)}" y2="${fmt(end.y + n.y * t)}" stroke="#1d1d1d" stroke-width="${LINE_STROKE}"/>`;
    const l2 = `  <line class="vano-ventana" x1="${fmt(start.x - n.x * t)}" y1="${fmt(start.y - n.y * t)}" x2="${fmt(end.x - n.x * t)}" y2="${fmt(end.y - n.y * t)}" stroke="#1d1d1d" stroke-width="${LINE_STROKE}"/>`;
    return [gap, l1, l2].join("\n");
  }
  if (opening.type === "pass") {
    return `${gap}\n  <polygon class="vano-paso" points="${toPoints(span)}" fill="none" stroke="#1d1d1d" stroke-width="${LINE_STROKE}" stroke-dasharray="60 40"/>`;
  }
  const symbol = doorSymbol(opening, { start, end, u, n, thickness: wall.thickness });
  if (symbol !== undefined) {
    const lines = symbol.lines.map(
      ([a, b]) =>
        `  <line class="vano-puerta-hoja" x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="#1d1d1d" stroke-width="${LINE_STROKE}"/>`,
    );
    const arcs = symbol.arcs.map(({ center, from, to, radius }) => {
      const turn = cross(sub(from, center), sub(to, center)) > 0 ? 1 : 0;
      return `  <path class="vano-puerta-arco" d="M ${fmt(from.x)} ${fmt(from.y)} A ${fmt(radius)} ${fmt(radius)} 0 0 ${turn} ${fmt(to.x)} ${fmt(to.y)}" fill="none" stroke="#5a5a5a" stroke-width="${LINE_STROKE / 2}" stroke-dasharray="40 30"/>`;
    });
    return [gap, ...lines, ...arcs].join("\n");
  }
  // Puerta: hoja perpendicular en la bisagra y arco de barrido.
  const hingeAtEnd = (opening.hinge ?? (opening.swing === "right" ? "end" : "start")) === "end";
  const hinge = hingeAtEnd ? end : start;
  const leafDir = opening.swing === "right" ? scale(n, -1) : n;
  const leafEnd = add(hinge, scale(leafDir, opening.width));
  const arcStart = leafEnd;
  const arcEnd = hingeAtEnd ? start : end;
  // Sentido del arco en SVG (Y hacia abajo): 1 si el barrido va en el sentido de los ángulos positivos.
  const sweep = cross(sub(arcStart, hinge), sub(arcEnd, hinge)) > 0 ? 1 : 0;
  const leaf = `  <line class="vano-puerta-hoja" x1="${fmt(hinge.x)}" y1="${fmt(hinge.y)}" x2="${fmt(leafEnd.x)}" y2="${fmt(leafEnd.y)}" stroke="#1d1d1d" stroke-width="${LINE_STROKE}"/>`;
  const arc = `  <path class="vano-puerta-arco" d="M ${fmt(arcStart.x)} ${fmt(arcStart.y)} A ${fmt(opening.width)} ${fmt(opening.width)} 0 0 ${sweep} ${fmt(arcEnd.x)} ${fmt(arcEnd.y)}" fill="none" stroke="#5a5a5a" stroke-width="${LINE_STROKE / 2}" stroke-dasharray="40 30"/>`;
  return [gap, leaf, arc].join("\n");
}

function soffitSvg(soffit: Soffit | undefined): string | undefined {
  if (soffit === undefined) return undefined;
  return `  <polygon class="cenefa" data-id="${esc(soffit.id)}" points="${toPoints(soffit.polygon)}" fill="#e8f0fe" fill-opacity="0.6" stroke="#4a6fa5" stroke-width="${LINE_STROKE}" stroke-dasharray="60 30"/>`;
}

function equipmentSvg(equipment: Equipment | undefined): string | undefined {
  if (equipment === undefined) return undefined;
  const dash = equipment.provisional ? ` stroke-dasharray="40 25"` : "";
  return [
    `  <polygon class="equipo${equipment.provisional ? " equipo-provisional" : ""}" data-id="${esc(equipment.id)}" points="${toPoints(equipmentPolygon(equipment))}" fill="#fff3c4" stroke="#8a6d00" stroke-width="${LINE_STROKE}"${dash}/>`,
    `  <text class="equipo-etiqueta" x="${fmt(equipment.position.x)}" y="${fmt(equipment.position.y)}" font-size="${TEXT_SIZE}" text-anchor="middle" dominant-baseline="middle">${esc(equipment.label)}</text>`,
  ].join("\n");
}

function dimensionSvg(doc: Doc, dimension: Dimension | undefined): string | undefined {
  if (dimension === undefined) return undefined;
  let from: Point;
  let to: Point;
  try {
    from = resolveRef(doc, dimension.from_ref);
    to = resolveRef(doc, dimension.to_ref);
  } catch {
    return undefined;
  }
  const length = dist(from, to);
  if (length < EPS) return undefined;
  const dir = unit(sub(to, from));
  const normal = scale(leftNormal(dir), dimension.offset);
  const a = add(from, normal);
  const b = add(to, normal);
  const mid = scale(add(a, b), 0.5);
  const label = dimension.value_override ?? length;
  const ext = `  <line class="cota-auxiliar" x1="${fmt(from.x)}" y1="${fmt(from.y)}" x2="${fmt(a.x)}" y2="${fmt(a.y)}" stroke="#2b6cb0" stroke-width="${LINE_STROKE / 2}"/>\n  <line class="cota-auxiliar" x1="${fmt(to.x)}" y1="${fmt(to.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="#2b6cb0" stroke-width="${LINE_STROKE / 2}"/>`;
  return [
    ext,
    `  <line class="cota" data-id="${esc(dimension.id)}" x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke="#2b6cb0" stroke-width="${LINE_STROKE / 2}"/>`,
    `  <text class="cota-valor" x="${fmt(mid.x)}" y="${fmt(mid.y)}" font-size="${TEXT_SIZE * 0.8}" text-anchor="middle" fill="#2b6cb0">${fmt(Math.round(label))} mm</text>`,
  ].join("\n");
}

function noteSvg(note: Note | undefined): string | undefined {
  if (note === undefined) return undefined;
  return `  <text class="nota" data-id="${esc(note.id)}" x="${fmt(note.position.x)}" y="${fmt(note.position.y)}" font-size="${TEXT_SIZE * 0.9}" fill="#444">${esc(note.text)}</text>`;
}

function underlaySvg(underlay: Underlay | undefined): string | undefined {
  if (underlay === undefined) return undefined;
  const t = underlay.transform;
  return `  <g class="calco-${underlay.kind}" data-id="${esc(underlay.id)}" transform="translate(${fmt(t.translate.x)} ${fmt(t.translate.y)}) rotate(${fmt(t.rotation)}) scale(${fmt(t.scale)})" opacity="${fmt(underlay.opacity)}"><rect width="${fmt(underlay.size.w)}" height="${fmt(underlay.size.h)}" fill="none" stroke="#999" stroke-dasharray="200 100"/></g>`;
}

function computeBounds(doc: Doc): { minX: number; minY: number; width: number; height: number } {
  const points: Point[] = [];
  for (const id of sortedIds(doc.walls)) points.push(...wallPolygon(doc.walls[id] as Wall));
  for (const id of sortedIds(doc.equipment))
    points.push(...equipmentPolygon(doc.equipment[id] as Equipment));
  for (const id of sortedIds(doc.soffits)) points.push(...(doc.soffits[id] as Soffit).polygon);
  for (const id of sortedIds(doc.notes)) points.push((doc.notes[id] as Note).position);
  if (points.length === 0) {
    return { minX: -MARGIN_MM, minY: -MARGIN_MM, width: 2 * MARGIN_MM, height: 2 * MARGIN_MM };
  }
  const minX = Math.min(...points.map((p) => p.x)) - MARGIN_MM;
  const maxX = Math.max(...points.map((p) => p.x)) + MARGIN_MM;
  const minY = Math.min(...points.map((p) => p.y)) - MARGIN_MM;
  const maxY = Math.max(...points.map((p) => p.y)) + MARGIN_MM;
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

function toPoints(points: readonly Point[]): string {
  return points.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ");
}

/** Número con 2 decimales y sin ceros sobrantes; `-0` se escribe como `0`. */
export function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100 + 0;
  return String(rounded);
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

/** Escapes text for SVG attribute and text nodes in a single pass. */
function esc(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => XML_ESCAPES[ch] ?? ch);
}
