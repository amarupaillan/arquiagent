import { type Doc, planDrawing } from "@arquiagent/plan-core";
import { fovOf, SHIFT } from "@arquiagent/scene-view/photographer";
import { screenPoint } from "@arquiagent/scene-view/screen";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pieceInPhoto } from "../components/plan/all-in-one/last-render.ts";
import {
  cornersToMatch,
  type Four,
  matchOf,
  savedMatch,
  saveMatch,
  toPhoto,
} from "../components/plan/all-in-one/sketch-match.ts";
import { areaOf } from "../components/plan/geometry.ts";
import type { SavedPhoto } from "../lib/photos/types.ts";
import { kitchen } from "./understand/fixture.ts";

const doc = kitchen() as unknown as Doc;
const room: Four = [
  { x: 0, y: 0 },
  { x: 5000, y: 0 },
  { x: 5000, y: 3000 },
  { x: 0, y: 3000 },
];
/** Una hoja fotografiada de lado: lo de arriba se ve más chico. */
const tilted: Four = [
  { x: 0.3, y: 0.2 },
  { x: 0.7, y: 0.22 },
  { x: 0.9, y: 0.8 },
  { x: 0.1, y: 0.78 },
];

describe("calzar el croquis con el plano", () => {
  it("las cuatro esquinas caen donde las tocó", () => {
    const place = toPhoto(matchOf(room, tilted)!)!;
    room.forEach((corner, i) => {
      expect(place(corner)!.x).toBeCloseTo(tilted[i]!.x, 9);
      expect(place(corner)!.y).toBeCloseTo(tilted[i]!.y, 9);
    });
  });

  it("respeta la perspectiva: el centro del recinto cae donde se cruzan las diagonales", () => {
    const place = toPhoto(matchOf(room, tilted)!)!;
    const { x, y } = place({ x: 2500, y: 1500 })!;
    const [a, b, c, d] = tilted;
    const on = (p: { x: number; y: number }, q: { x: number; y: number }) =>
      (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
    expect(on(a, c)).toBeCloseTo(0, 9);
    expect(on(b, d)).toBeCloseTo(0, 9);
  });

  it("no acepta marcas cruzadas, repetidas, en línea ni al revés", () => {
    const [a, b, c, d] = tilted;
    expect(matchOf(room, [a, c, b, d])).toBeNull();
    expect(matchOf(room, [a, a, c, d])).toBeNull();
    expect(matchOf(room, [d, c, b, a])).toBeNull();
    const line = [0.1, 0.2, 0.3, 0.4].map((x) => ({ x, y: 0.5 })) as unknown as Four;
    expect(matchOf(room, line)).toBeNull();
  });

  it("elige cuatro esquinas que existen y abarcan casi todo el plano", () => {
    const drawing = planDrawing(doc);
    const corners = cornersToMatch(drawing)!;
    const all = drawing.rooms.flatMap((item) => item.polygon);
    for (const corner of corners) expect(all).toContainEqual(corner);
    expect(areaOf(corners)).toBeGreaterThan(
      0.6 * Math.max(...drawing.rooms.map((r) => areaOf(r.polygon))),
    );
  });

  it("sin un recinto cerrado no hay qué calzar", () => {
    expect(cornersToMatch({ ...planDrawing(doc), rooms: [] })).toBeNull();
  });

  describe("guardado", () => {
    const kept = new Map<string, string>();
    afterEach(() => {
      vi.unstubAllGlobals();
      kept.clear();
    });
    const store = () =>
      vi.stubGlobal("window", {
        localStorage: {
          getItem: (key: string) => kept.get(key) ?? null,
          setItem: (key: string, value: string) => kept.set(key, value),
          removeItem: (key: string) => kept.delete(key),
        },
      });

    it("se recuerda por foto, y algo guardado a medias no rompe nada", () => {
      store();
      const match = matchOf(room, tilted)!;
      saveMatch("a.jpg", match);
      expect(savedMatch("a.jpg")).toEqual(match);
      expect(savedMatch("b.jpg")).toBeNull();
      for (const broken of ["{", "7", '{"plan":[1,2,3,4],"photo":[]}']) {
        kept.set("mesa:croquis:a.jpg", broken);
        expect(savedMatch("a.jpg")).toBeNull();
      }
    });
  });
});

describe("la pieza en el último render", () => {
  const [id, piece] = Object.entries(doc.equipment)[0]!;
  const at = { x: piece.position.x / 1000, z: piece.position.y / 1000 };
  const photo = (from: { x: number; z: number }): SavedPhoto => ({
    id: "f",
    at: "2026-12-23T12:00:00Z",
    revision: "r1",
    version: 1,
    width: 1600,
    height: 900,
    samples: 1,
    camera: {
      position: { x: at.x + from.x, y: 1.5, z: at.z + from.z },
      target: { x: at.x, y: 0.8, z: at.z },
      lens: 24,
    },
  });

  it("si la cámara la mira, el marco queda al medio y adentro de la foto", () => {
    const box = pieceInPhoto(doc, id, photo({ x: 2, z: 3 }))!;
    expect(box.x0).toBeGreaterThanOrEqual(0);
    expect(box.x1).toBeLessThanOrEqual(1);
    expect(box.x0).toBeLessThan(0.5);
    expect(box.x1).toBeGreaterThan(0.5);
  });

  it("cuenta que el lente del render va corrido hacia abajo: todo sale un poco más arriba", () => {
    const shot = photo({ x: 2, z: 3 });
    const look = { ...shot.camera, fov_deg: fovOf(24, 16 / 9), width: 1600, height: 900 };
    const top = { x: at.x, y: piece.height! / 1000, z: at.z };
    const plain = screenPoint(top, look)!.y / 900;
    const box = pieceInPhoto(doc, id, shot)!;
    expect(box.y0).toBeLessThan(plain - SHIFT + 0.02);
  });

  it("si queda detrás de quien mira, no marca nada", () => {
    const away = photo({ x: 2, z: 3 });
    away.camera.target = { x: at.x + 4, y: 1.5, z: at.z + 6 };
    expect(pieceInPhoto(doc, id, away)).toBeNull();
  });

  it("una pieza que no está en esa versión no se marca", () => {
    expect(pieceInPhoto(doc, "otra", photo({ x: 2, z: 3 }))).toBeNull();
  });
});
