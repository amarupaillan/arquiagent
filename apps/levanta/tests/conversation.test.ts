import { describe, expect, it } from "vitest";
import {
  clashOf,
  doorOf,
  expectedMm,
  inUse,
  isOdd,
  leaveForLater,
  measured,
  measuredAgain,
  optionsOf,
  type ReadyRoom,
  sayChanged,
  sayInUse,
  sealOf,
  settle,
  type Settled,
  sizeOf,
  type Tool,
  undo,
  verifiedWalls,
  warningsOf,
  withCommonDoor,
  withSheet,
} from "../src/logic/conversation.ts";
import { readRoom } from "../src/logic/room.ts";
import { element, elements, NOW, readyRoom } from "./kitchen.ts";

/** Measures the whole length of something. */
const measure = (room: ReadyRoom, id: string, mm: number, tool: Tool = "known"): Settled => {
  const thing = element(id);
  const { a, b } = thing.longest;
  return settle(
    measured(room, {
      element: thing,
      a: { point: a, byHand: false },
      b: { point: b, byHand: false },
      mm,
      tool,
      zoom: 50,
    }),
    NOW,
  );
};
const version = (settled: Settled) => {
  const used = inUse(settled);
  if (!used) throw new Error("no size");
  return used;
};
const wallMm = (settled: Settled) => sizeOf(elements, version(settled)).mm;
const conflictOf = (settled: Settled) => {
  if (settled.state.status !== "conflict") throw new Error(settled.state.status);
  const [first] = settled.state.conflicts;
  if (!first) throw new Error("no conflict");
  return first;
};

describe("the size (AC-D6)", () => {
  it("without references there is no size and it says so", () => {
    const start = settle(readyRoom(), NOW);
    expect(inUse(start)).toBeNull();
    expect(sealOf(inUse(start))).toEqual({ type: "none", text: "Sin tamaño todavía" });
  });

  it("says which reference it uses and with what error", () => {
    const used = version(measure(readyRoom(), "b1", 900));
    expect(sealOf(used)).toEqual({ type: "in_use", text: "Referencia: el horno, 0,90 m" });
    expect(sayInUse(elements, used)).toMatch(
      /^Estoy usando el horno como referencia\. Con eso, el muro F mide unos 5,00 m, con un error de unos \d+ cm\.$/,
    );
  });

  it("a better measure changes every size at once", () => {
    const first = measure(readyRoom(), "b1", 906);
    const second = measure(first.room, "b2", 2400);
    expect(wallMm(first)).toBeCloseTo((906 / 0.72) * 4);
    expect(wallMm(second)).not.toBeCloseTo(wallMm(first), 0);
    expect(version(second).rel_error).toBeLessThan(version(first).rel_error);
    expect(sayChanged(elements, version(first), version(second), "el mesón")).toMatch(
      /^Listo, ahora uso el mesón\. El muro F pasó de 5,03 a 5,0\d m, y el error bajó de \d+ a \d+ cm\.$/,
    );
  });

  it("when it barely changes it says that the measure fits", () => {
    const first = measure(readyRoom(), "b1", 900);
    const second = measure(first.room, "m6", 5000, "laser");
    expect(sayChanged(elements, version(first), version(second), "el muro F")).toMatch(
      /^Tu medida calza: el muro F sigue en 5,00 m, y el error bajó/,
    );
  });

  it("does not say that the error went down when it did not", () => {
    const first = measure(readyRoom(), "m6", 5000, "laser");
    const again = measure(first.room, "m6", 5000, "known");
    expect(sayChanged(elements, version(first), version(again), "el muro F")).toBe(
      sayInUse(elements, version(again)),
    );
  });

  it("names two references, and counts the rest", () => {
    const two = measure(measure(readyRoom(), "b1", 900).room, "b2", 2400);
    expect(sayInUse(elements, version(two))).toMatch(/^Estoy usando el mesón y el horno\. Con eso/);
    const three = measure(two.room, "b4", 1600);
    expect(sayInUse(elements, version(three))).toMatch(/^Estoy usando el mesón y 2 medidas más\./);
  });

  it("measuring the same thing again replaces it, also touching the ends the other way round", () => {
    const first = measure(readyRoom(), "b2", 2400);
    const thing = element("b2");
    const { a, b } = thing.longest;
    const again = measured(first.room, {
      element: thing,
      a: { point: b, byHand: false },
      b: { point: a, byHand: false },
      mm: 2420,
      tool: "tape",
      zoom: 50,
    });
    expect(again.references).toHaveLength(1);
    expect(again.references[0]).toMatchObject({ id: "r1", real_mm: 2420, kind: "tape" });
  });

  it("an end chosen by hand carries the error of the finger", () => {
    const thing = element("b2");
    const { a, b } = thing.longest;
    const by = (byHand: boolean) =>
      measured(readyRoom(), {
        element: thing,
        a: { point: a, byHand },
        b: { point: b, byHand },
        mm: 2400,
        tool: "known",
        zoom: 50,
      }).references[0]?.scan_error ?? 0;
    expect(by(false)).toBeCloseTo(thing.sigma);
    expect(by(true)).toBeGreaterThan(10 * by(false));
  });

  it("a whole wall with laser or tape is verified; from memory it is not", () => {
    for (const [tool, verified] of [
      ["laser", ["m6"]],
      ["tape", ["m6"]],
      ["known", []],
    ] as const) {
      const settled = measure(readyRoom(), "m6", 5000, tool);
      expect([...verifiedWalls(settled.room, version(settled))]).toEqual(verified);
    }
  });

  it("asks before using a number that does not look like the 3D", () => {
    const used = version(measure(readyRoom(), "b1", 900));
    const { a, b } = element("b2").longest;
    const expected = expectedMm(used, a, b);
    expect(expected).toBeCloseTo(2400);
    expect([
      isOdd(2400, expected),
      isOdd(3000, expected),
      isOdd(3200, expected),
      isOdd(240, expected),
    ]).toEqual([false, false, true, true]);
    expect(isOdd(9999, expectedMm(null, a, b))).toBe(false);
  });

  it("undoing goes back to the size from before, as a new version", () => {
    const first = measure(readyRoom(), "b1", 900);
    const second = measure(first.room, "b2", 2390);
    const back = undo(second.room, version(first), NOW);
    expect(wallMm(back)).toBeCloseTo(wallMm(first));
    expect(back.room.history).toHaveLength(3);
    expect(back.room.references.map(({ label }) => label)).toEqual(["el horno"]);
  });

  it("with no reference in use, the last version of the history does not count", () => {
    const first = measure(readyRoom(), "b1", 900);
    const none = settle({ ...first.room, references: [] }, NOW);
    expect(none.room.history).toHaveLength(1);
    expect(inUse(none)).toBeNull();
  });
});

describe("a provisional size is always said (AC-D8)", () => {
  const door = doorOf(elements);
  const provisional = () => settle(withCommonDoor(readyRoom(), door!), NOW);

  it("a common door gives one, marked, with the error of a guess", () => {
    const used = version(provisional());
    expect(sealOf(used)).toEqual({ type: "provisional", text: "Tamaño provisional" });
    expect(sayInUse(elements, used)).toBe(
      "Esto es provisional. Supuse que la puerta mide 0,80 m, como una común. El muro F daría 4,44 m, pero puede fallar en 29 cm.",
    );
  });
  it("never by itself", () => {
    expect(readyRoom().references).toEqual([]);
  });
  it("goes away with the first real measure, even if they do not agree", () => {
    const real = measure(provisional().room, "b2", 2400);
    expect(real.state.status).toBe("ok");
    expect(sealOf(version(real)).type).toBe("in_use");
    expect(wallMm(real)).toBeCloseTo(5000);
  });
});

describe("two measures that do not agree (AC-D7)", () => {
  const start = () => measure(readyRoom(), "b2", 2400);

  it("shows both and blames none when there are only two", () => {
    const clash = measure(start().room, "m6", 5300, "tape");
    const { both, suspect, text } = clashOf(clash.room, elements, conflictOf(clash));
    expect(suspect).toBeNull();
    expect(both.map(({ label }) => label)).toEqual(["el muro F", "el mesón"]);
    expect(text).toBe(
      "El mesón mide 2,40 m, y con eso el muro F daría 5,00. Pero anotaste 5,30. ¿Cuál mides de nuevo?",
    );
    expect(wallMm(clash)).toBeCloseTo(5000);
  });

  it("the phrase is also true when neither is the long wall", () => {
    const clash = measure(start().room, "b1", 1100);
    expect(clashOf(clash.room, elements, conflictOf(clash)).text).toBe(
      "El mesón mide 2,40 m, y con eso el horno daría 0,90. Pero anotaste 1,10. ¿Cuál mides de nuevo?",
    );
  });

  it("with others that agree, it offers first the odd one out", () => {
    const three = measure(measure(start().room, "b4", 1600).room, "m6", 5600, "tape");
    const { both, suspect } = clashOf(three.room, elements, conflictOf(three));
    expect(both[0].label).toBe("el muro F");
    expect(suspect).toBe(both[0].id);
  });

  it("leaving it for later keeps the size and remembers that it is pending", () => {
    const clash = measure(start().room, "m6", 5300, "tape");
    const later = leaveForLater(clash.room, conflictOf(clash), NOW);
    expect(later.state.status).toBe("ok");
    expect(wallMm(later)).toBeCloseTo(5000);
    expect(later.room.pending).toEqual(conflictOf(clash).ids);
    // The number is not thrown away.
    expect(later.room.references.map(({ real_mm, status }) => [real_mm, status])).toEqual([
      [2400, "active"],
      [5300, "proposed"],
    ]);
  });

  it("measuring one of the two again solves it", () => {
    const clash = measure(start().room, "m6", 5300, "tape");
    const later = leaveForLater(clash.room, conflictOf(clash), NOW);
    for (const room of [clash.room, later.room]) {
      const solved = measure(room, "m6", 5000, "tape");
      expect(solved.state.status).toBe("ok");
      expect(solved.room.pending).toBeNull();
      expect(version(solved).references).toHaveLength(2);
    }
  });

  it("a different measure does not hide the one that was left", () => {
    const clash = measure(start().room, "m6", 5300, "tape");
    const later = leaveForLater(clash.room, conflictOf(clash), NOW);
    expect(measure(later.room, "b1", 900).state.status).toBe("conflict");
  });
});

describe("what to measure", () => {
  const labels = (room: ReadyRoom) =>
    optionsOf(room, elements).map((option) =>
      option.type === "element"
        ? option.element.label
        : option.type === "pick"
          ? option.what
          : "sheet",
    );
  it("offers the most useful first, and then to point at something else", () => {
    expect(labels(readyRoom())).toEqual([
      "el muro F",
      "el mesón",
      "la campana",
      "wall",
      "opening",
      "box",
    ]);
  });
  it("does not offer again what is already in use", () => {
    expect(labels(measure(readyRoom(), "b2", 2400).room).slice(0, 3)).toEqual([
      "el muro F",
      "la campana",
      "la cocina",
    ]);
  });
  it("the letter sheet, only when it was photographed: it needs no typing", () => {
    expect(labels(readyRoom(true))).toContain("sheet");
    const settled = settle(withSheet(readyRoom(true)), NOW);
    expect(wallMm(settled)).toBeCloseTo(5000, -1);
    expect(version(settled).provisional).toBe(false);
  });
});

describe("measuring one of the two again", () => {
  it("only the number changes: the ends and what they are worth stay", () => {
    const wall = element("m6");
    const { a, b } = wall.longest;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: 0 };
    const room = measured(readyRoom(), {
      element: wall,
      a: { point: a, byHand: false },
      b: { point: middle, byHand: true },
      mm: 9_000,
      tool: "known",
      zoom: 50,
    });
    const [before] = room.references;
    const [after] = measuredAgain(room, "r1", 2_510, "laser").references;
    expect(after).toEqual({ ...before, kind: "laser", real_mm: 2_510, real_error_mm: 2 });
  });
  it("replaces it even when the ends are other ones: there are still two", () => {
    const first = measure(readyRoom(), "b2", 2_400);
    const clash = measure(first.room, element("m6").id, 4_000);
    expect(clash.state.status).toBe("conflict");
    const wrong = clash.room.references.find(({ target }) => target === "m6");
    const wall = element("m6");
    const { a, b } = wall.longest;
    const half = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: 0 };
    const again = settle(
      measured(clash.room, {
        element: wall,
        a: { point: a, byHand: false },
        b: { point: half, byHand: true },
        mm: 2_510,
        tool: "tape",
        zoom: 50,
        again: wrong?.id,
      }),
      NOW,
    );
    expect(again.room.references).toHaveLength(2);
    expect(again.state.status).toBe("ok");
  });
});

describe("the shape comes before the size", () => {
  const warn = (code: "ROOM_DOUBTFUL" | "FEW_POINTS", message: string) => ({
    code,
    ids: [],
    message,
  });
  const withWarnings = (...warnings: ReturnType<typeof warn>[]): ReadyRoom => {
    const room = readyRoom();
    const { result } = room;
    return { ...room, result: { ...result, geometry: { ...result.geometry, warnings } } };
  };

  it("without warnings it goes straight to the size", () => {
    expect(warningsOf(readyRoom())).toEqual({ doubtful: false, messages: [], pending: false });
  });
  it("shows what the engine warned, the doubtful outline first and each phrase once", () => {
    const room = withWarnings(
      warn("FEW_POINTS", "Pocos puntos."),
      warn("ROOM_DOUBTFUL", "Puede faltar una parte."),
      warn("FEW_POINTS", "Pocos puntos."),
    );
    expect(warningsOf(room)).toEqual({
      doubtful: true,
      messages: ["Puede faltar una parte.", "Pocos puntos."],
      pending: true,
    });
  });
  it("asks only once, and remembers it after closing the app", () => {
    const room = withWarnings(warn("ROOM_DOUBTFUL", "Puede faltar una parte."));
    const back = readRoom(JSON.stringify({ ...room, shape_seen: true })) as ReadyRoom;
    expect(warningsOf(back).pending).toBe(false);
  });
});
