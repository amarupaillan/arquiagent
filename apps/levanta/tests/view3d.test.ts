import { describe, expect, it } from "vitest";
import { bare, elementsOf, longestWall } from "../src/logic/elements.ts";
import { exampleResult } from "../src/logic/example.ts";
import {
  fit,
  isBehind,
  lensAt,
  pick,
  project,
  snap,
  turnFor,
  visibleFaces,
} from "../src/logic/view3d.ts";
import { element, elements } from "./kitchen.ts";

const size = { width: 390, height: 340 };
const margin = { x: 40, top: 20, bottom: 40 };
const everything = elements.flatMap(({ vertices }) => vertices);
const view = fit(everything, size, margin);
const walls = elements.filter(({ kind }) => kind === "wall");

describe("the things of the scan", () => {
  it("names walls by letter and openings by type", () => {
    expect(elements.map(({ label }) => label)).toEqual([
      ..."ABCDEF".split("").map((letter) => `el muro ${letter}`),
      "la puerta P1",
      "la ventana V1",
      "el horno",
      "el mesón",
      "la cocina",
      "la campana",
    ]);
    expect(longestWall(elements).label).toBe("el muro F");
    expect(bare("el mesón")).toBe("Mesón");
  });
  it("a box nobody recognised has no name of its own", () => {
    const [box] = elementsOf({ ...exampleResult(false), names: {} }).filter(
      ({ kind }) => kind === "box",
    );
    expect(box).toMatchObject({ named: false, label: "el mueble" });
  });
  it("the oven is turned: its long side goes along the wall behind it", () => {
    const { a, b, length } = element("b1").longest;
    expect(length).toBeCloseTo(0.72);
    expect(a.x).toBeCloseTo(b.x);
    // Its front looks to the room, away from wall A.
    expect(a.x).toBeCloseTo(0.64);
  });
  it("the door is on its wall", () => {
    const { a, b } = element("v1").longest;
    expect([a.x, a.y, b.x, b.y].map((v) => Math.round(v * 100) / 100)).toEqual([1.04, 0, 0.32, 0]);
  });
});

describe("the 3D on screen", () => {
  it("everything fits, with its margin", () => {
    for (const { x, y } of everything.map((point) => project(point, view))) {
      expect(x).toBeGreaterThanOrEqual(margin.x - 1e-6);
      expect(x).toBeLessThanOrEqual(size.width - margin.x + 1e-6);
      expect(y).toBeGreaterThanOrEqual(margin.top - 1e-6);
      expect(y).toBeLessThanOrEqual(size.height - margin.bottom + 1e-6);
    }
  });
  it("walls in front do not hide the room, and turning changes which ones", () => {
    const behind = (turn: number) =>
      walls.filter((wall) => isBehind(wall, { ...view, turn })).map(({ id }) => id);
    expect(behind(-24)).toEqual(["m1", "m2", "m4"]);
    expect(behind(156)).toEqual(["m3", "m5", "m6"]);
  });
  it("shows three faces of a box: two sides and the top", () => {
    const faces = visibleFaces(element("b2"), view);
    expect(faces).toHaveLength(3);
    expect(faces).toContainEqual([4, 5, 6, 7]);
  });
});

describe("touching", () => {
  const near = (point: { x: number; y: number }, by: number) => ({ x: point.x + by, y: point.y });
  const mesa = element("b2");
  const close = fit(mesa.vertices, size, margin);

  it("finds the thing under the finger, the nearest to the person", () => {
    const centre = project({ x: 2.08, y: 0.28, z: 0.72 }, view);
    expect(pick(elements, view, centre)?.id).toBe("b2");
    expect(pick(walls, view, project({ x: 0, y: 1.6, z: 1 }, view))?.id).toBe("m1");
    expect(pick(elements, view, { x: 2, y: 2 })).toBeNull();
  });
  it("a wall in front is touched on its line of the floor", () => {
    expect(pick(walls, view, project({ x: 2, y: 0, z: 0 }, view))?.id).toBe("m6");
  });
  it("copies the corner exactly when the finger is near it", () => {
    const end = snap(mesa, close, near(project(mesa.longest.a, close), 12));
    expect(end).toEqual({ point: mesa.longest.a, byHand: false });
  });
  it("else it goes to the edge, and says it was by hand", () => {
    const { a, b } = mesa.longest;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: a.z };
    const end = snap(mesa, close, { ...project(middle, close), y: project(middle, close).y + 5 });
    expect(end?.byHand).toBe(true);
    expect(end?.point.x).toBeCloseTo(middle.x, 1);
  });
  it("too far from the drawing there is nothing", () => {
    const { x, y } = project(mesa.longest.a, close);
    expect(snap(mesa, close, { x: x - 60, y: y - 60 })).toBeNull();
  });
});

describe("a thing alone", () => {
  it.each(elements.map(({ id, label }) => [label, id]))(
    "%s shows its whole length and both ends can be touched",
    (_, id) => {
      const one = element(id);
      const turned = fit(one.vertices, size, margin, turnFor(one));
      const [a, b] = [project(one.longest.a, turned), project(one.longest.b, turned)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(80);
      expect(snap(one, turned, a)).toEqual({ point: one.longest.a, byHand: false });
      expect(snap(one, turned, b)).toEqual({ point: one.longest.b, byHand: false });
    },
  );
  it("the lens does not hide what the finger touches, nor leaves by the left or the top", () => {
    for (const finger of [
      { x: 300, y: 300 },
      { x: 20, y: 300 },
      { x: 200, y: 10 },
    ]) {
      const lens = lensAt(finger, 120);
      expect(lens.x).toBeGreaterThanOrEqual(60);
      expect(lens.y).toBeGreaterThanOrEqual(60);
      expect(Math.hypot(lens.x - finger.x, lens.y - finger.y)).toBeGreaterThan(60);
    }
    expect(lensAt({ x: 300, y: 300 }, 120)).toEqual({ x: 240, y: 172 });
    expect(lensAt({ x: 20, y: 300 }, 120).x).toBe(80);
  });
});
