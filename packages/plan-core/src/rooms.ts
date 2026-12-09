import type { Wall } from "@arquiagent/ops-schema";

import { DEFAULT_SNAP_TOLERANCE_MM } from "./defaults.ts";
import type { Doc } from "./doc.ts";
import { sortedIds } from "./doc.ts";
import { dist, dot, EPS, pointSegmentDistance, type Point, signedArea, sub } from "./geometry.ts";
import { compareText } from "./shared.ts";

export interface DetectedRoom {
  /** Id derivado de sus muros de contorno (`R:w1|w2|…`). No se guarda en el documento. */
  id: string;
  name: string;
  boundary_wall_ids: string[];
  /** Contorno sobre el eje de los muros, sentido antihorario, mm. */
  polygon: Point[];
  /** Área medida al eje de los muros (no libre), mm². */
  area_mm2: number;
  area_m2: number;
}

export interface DetectRoomsOptions {
  /** Tolerancia para agrupar extremos en un mismo nodo (mm). Por defecto 20. */
  snapToleranceMm?: number;
}

/**
 * Detecta recintos como caras del grafo planar de los muros (nodos = extremos,
 * aristas = muros). Función pura, no guarda nada en el documento.
 *
 * Muros `demolish` no forman contorno (van a desaparecer, igual que en `validate`).
 * Un extremo sobre el interior de otro muro (unión en T) es un nodo: el muro se
 * parte ahí. El área es al eje de los muros. El id (`R:w1|w4|…`) sale de los muros
 * del contorno, no del orden de cálculo.
 */
export function detectRooms(doc: Doc, options: DetectRoomsOptions = {}): DetectedRoom[] {
  const tol = options.snapToleranceMm ?? DEFAULT_SNAP_TOLERANCE_MM;

  // 1. Nodos: extremos agrupados por distancia <= tol, en orden determinista.
  const nodes: Point[] = [];
  const nodeOf = (p: Point): number => {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    nodes.forEach((node, index) => {
      const d = dist(node, p);
      if (d <= tol && d < bestDistance) {
        best = index;
        bestDistance = d;
      }
    });
    if (best >= 0) return best;
    nodes.push({ x: p.x, y: p.y });
    return nodes.length - 1;
  };

  // 2. Aristas: cada muro se parte en los nodos que caen sobre su interior (uniones en T).
  // Medios aristas: 2e = origen→destino, 2e+1 = destino→origen. edgeWall[e] es el muro de la arista.
  const interiorNodes = (wall: { a: Point; b: Point }, u: number, v: number): number[] => {
    const length = dist(wall.a, wall.b);
    const found: Array<{ k: number; t: number }> = [];
    nodes.forEach((node, k) => {
      if (k === u || k === v) return;
      if (dist(node, wall.a) <= tol || dist(node, wall.b) <= tol) return;
      if (pointSegmentDistance(node, wall.a, wall.b) > tol) return;
      const t = dot(sub(node, wall.a), sub(wall.b, wall.a)) / (length * length);
      if (t <= 0 || t >= 1) return;
      found.push({ k, t });
    });
    found.sort((x, y) => x.t - y.t || x.k - y.k);
    return found.map((entry) => entry.k);
  };
  // Primero todos los extremos (crean los nodos), después se parten las aristas.
  const live: Array<{ id: string; wall: Wall; u: number; v: number }> = [];
  for (const id of sortedIds(doc.walls)) {
    const wall = doc.walls[id];
    if (wall === undefined || wall.kind === "demolish") continue;
    live.push({ id, wall, u: nodeOf(wall.a), v: nodeOf(wall.b) });
  }
  const edgeWall: string[] = [];
  const halfOrigin: number[] = [];
  const halfDest: number[] = [];
  for (const { id, wall, u, v } of live) {
    if (u === v) continue;
    const chain = [u, ...interiorNodes(wall, u, v), v];
    for (let i = 0; i + 1 < chain.length; i += 1) {
      const p = chain[i];
      const q = chain[i + 1];
      if (p === undefined || q === undefined || p === q) continue;
      edgeWall.push(id);
      halfOrigin.push(p, q);
      halfDest.push(q, p);
    }
  }

  // 3. Salientes de cada nodo, ordenadas por ángulo (antihorario).
  const outgoing: number[][] = nodes.map(() => []);
  halfOrigin.forEach((origin, half) => outgoing[origin]?.push(half));
  const angleOf = (half: number): number => {
    const from = nodes[halfOrigin[half] ?? 0];
    const to = nodes[halfDest[half] ?? 0];
    return Math.atan2((to?.y ?? 0) - (from?.y ?? 0), (to?.x ?? 0) - (from?.x ?? 0));
  };
  for (const list of outgoing) {
    list.sort((x, y) => angleOf(x) - angleOf(y));
  }

  // 4. Recorrido de caras: siguiente media arista = la anterior (horaria) al gemelo.
  const visited = new Array<boolean>(halfOrigin.length).fill(false);
  const faces: Array<{ nodes: number[]; halves: number[] }> = [];
  for (let start = 0; start < halfOrigin.length; start += 1) {
    if (visited[start]) continue;
    const faceNodes: number[] = [];
    const faceHalves: number[] = [];
    let current = start;
    let guard = 0;
    do {
      visited[current] = true;
      faceHalves.push(current);
      faceNodes.push(halfOrigin[current] ?? 0);
      const twin = current % 2 === 0 ? current + 1 : current - 1;
      const at = halfDest[current] ?? 0;
      const list = outgoing[at] ?? [];
      const index = list.indexOf(twin);
      const next = list[(index - 1 + list.length) % list.length];
      if (next === undefined) break;
      current = next;
      guard += 1;
    } while (current !== start && guard <= halfOrigin.length);
    faces.push({ nodes: faceNodes, halves: faceHalves });
  }

  // 5. Caras acotadas: área con signo positiva (antihorario). La cara exterior es negativa.
  const rooms: DetectedRoom[] = [];
  for (const face of faces) {
    const polygon = face.nodes.map((node) => ({ x: nodes[node]?.x ?? 0, y: nodes[node]?.y ?? 0 }));
    const area = signedArea(polygon);
    if (area <= EPS) continue;
    const boundary = [...new Set(face.halves.map((half) => edgeWall[Math.floor(half / 2)] ?? ""))]
      .filter((id) => id !== "")
      .sort();
    rooms.push({
      id: "",
      name: "",
      boundary_wall_ids: boundary,
      polygon,
      area_mm2: area,
      area_m2: area / 1_000_000,
    });
  }

  rooms.sort((x, y) => compareText(x.boundary_wall_ids.join("|"), y.boundary_wall_ids.join("|")));
  return rooms.map((room, index) => ({
    ...room,
    id: `R:${room.boundary_wall_ids.join("|")}`,
    name: `Recinto ${index + 1}`,
  }));
}
