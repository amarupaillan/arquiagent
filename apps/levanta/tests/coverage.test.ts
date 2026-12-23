import { describe, expect, it } from "vitest";
import { coverage, type Look, MIN_PHOTOS, missing, sideOf, SIDES } from "../src/logic/coverage.ts";

const WALL = 0;
const FLOOR = 40;
const look = (side: number, below = WALL, turn = 1): Look => ({ turn, heading: side * 30, below });
const all = [...Array(SIDES).keys()];
const around = (below: number, turn = 1, skip: number[] = []) =>
  all.filter((side) => !skip.includes(side)).map((side) => look(side, below, turn));

describe("the turn (AC-D2)", () => {
  it("has twelve sides, and north goes from -15 to 15 degrees", () => {
    expect([0, 14, 16, 344, 346, 359].map(sideOf)).toEqual([0, 0, 1, 11, 0, 0]);
  });

  it("knows walls from floor and leaves the ceiling out", () => {
    const { walls, floor } = coverage(
      [look(0, 5), look(1, 24), look(2, 26), look(3, -50), look(4, 85)],
      1,
    );
    expect([...walls]).toEqual([0, 1]);
    expect([...floor]).toEqual([2]);
  });

  it("does not add up sides of two different turns", () => {
    const half = [...around(WALL, 1, [6, 7, 8, 9, 10, 11]), ...around(WALL, 2, [0, 1, 2, 3, 4, 5])];
    expect(coverage(half, 2).walls.size).toBe(6);
  });

  it("a turn that was already complete still counts after closing the app", () => {
    const { walls, floor } = coverage([...around(WALL), ...around(FLOOR), look(0, WALL, 2)], 2);
    expect([walls.size, floor.size]).toEqual([SIDES, SIDES]);
  });

  it("a photo that does not know where it looked covers nothing", () => {
    expect(coverage([{ turn: 1, heading: null, below: 0 }], 1).walls.size).toBe(0);
  });
});

describe("what is missing, one thing at a time", () => {
  it("first a side without walls, even if the floor is missing too", () => {
    expect(missing(around(WALL, 1, [3]), 1, 0)).toEqual({
      what: "walls",
      sides: [3],
      side: "a la derecha",
    });
  });
  it("then a side without floor", () => {
    expect(missing([...around(WALL), ...around(FLOOR, 1, [9])], 1, 0)).toEqual({
      what: "floor",
      sides: [9],
      side: "a la izquierda",
    });
  });
  it("then the corners, until there are enough photos", () => {
    const covered = [...around(WALL), ...around(FLOOR)];
    expect(missing(covered, 1, 0)).toEqual({ what: "corners" });
    const enough = [...covered, ...Array<Look>(MIN_PHOTOS - covered.length).fill(look(0))];
    expect(missing(enough, 1, 0)).toEqual({ what: "nothing" });
    expect(missing(enough.slice(1).concat(look(0)).slice(1), 1, 0).what).not.toBe("nothing");
  });
  it("many photos do not replace a side", () => {
    expect(missing([...Array<Look>(100).fill(look(0)), ...around(FLOOR)], 1, 0).what).toBe("walls");
  });
  it("says the side from where the person looks", () => {
    const photos = around(WALL, 1, [6]);
    expect(missing(photos, 1, 0)).toMatchObject({ side: "detrás de ti" });
    expect(missing(photos, 1, 90)).toMatchObject({ side: "a la derecha" });
    expect(missing(photos, 1, 270)).toMatchObject({ side: "a la izquierda" });
  });
  it("marks up to three in a row, the nearest", () => {
    expect(missing(around(WALL, 1, [2, 3, 4, 5]), 1, 0)).toMatchObject({ sides: [2, 3, 4] });
    expect(missing(around(WALL, 1, [2, 3, 4, 5]), 1, 180)).toMatchObject({ sides: [5, 4, 3] });
  });
  it("without a gyroscope it does not say that the turn is complete", () => {
    expect(
      missing([...around(WALL), ...around(FLOOR), ...Array<Look>(80).fill(look(0))], 1, null),
    ).toEqual({
      what: "corners",
    });
  });
});
