import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseSpecial, SPECIAL_LIMITS, SpecialRejected, writeSpecial } from "../src/special.ts";

const again = (text: string, k = 1) => writeSpecial(parseSpecial(text), k);
const refused = (text: string) => {
  try {
    parseSpecial(text);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecialRejected);
    return (error as Error).message;
  }
  throw new Error(`accepted: ${text}`);
};

describe("special piece: what is accepted", () => {
  it.each([
    ["box(600, 500, 800, at=(0, 0, 400))", "box(600, 500, 800, at=(0, 0, 400))"],
    ["cyl(50,200,axis=x,at=(1,-2,3))", "cyl(50, 200, axis=x, at=(1, -2, 3))"],
    ["cone(100, 0, 50)", "cone(100, 0, 50, at=(0, 0, 0))"],
    ["sphere(40)\n | move(1, 2, 3.5)", "sphere(40, at=(0, 0, 0)) | move(1, 2, 3.5)"],
    [
      "extrude2d([(0,0),(9,0),(9,9)], -1, 5) | rot(0, 0, 30)",
      "extrude2d([(0, 0), (9, 0), (9, 9)], -1, 5) | rot(0, 0, 30)",
    ],
    [
      "box(9,9,9) | cut(cyl(2,20) | move(1,0,0)) | add(sphere(3)) | intersect(box(8,8,8))",
      "box(9, 9, 9, at=(0, 0, 0)) | cut(cyl(2, 20, axis=z, at=(0, 0, 0)) | move(1, 0, 0)) | add(sphere(3, at=(0, 0, 0))) | intersect(box(8, 8, 8, at=(0, 0, 0)))",
    ],
  ])("%s", (text, written) => expect(again(text)).toBe(written));

  it("grows lengths with the scale, not angles", () => {
    expect(again("cyl(10, 20, at=(1, 2, 3)) | rot(0, 90, 0) | move(5, 0, 0)", 2)).toBe(
      "cyl(20, 40, axis=z, at=(2, 4, 6)) | rot(0, 90, 0) | move(10, 0, 0)",
    );
  });
});

describe("special piece: what never gets to the engine", () => {
  it.each([
    ["reading a file", 'load("/etc/passwd")'],
    ["reading a file without quotes", "load(secret)"],
    ["reading a file inside a step", "box(9,9,9) | add(load(x))"],
    ["importing", "import os"],
    ["running something", 'system("rm -rf /")'],
    ["running something in the shell", "$(whoami)"],
    ["repeating", "box(9,9,9) | add([box(1,1,1) for i in range(1000000000)])"],
    ["repeating points", "extrude2d([(i,i) for i in range(9)], 0, 5)"],
    ["repeating with a pattern", "box(9,9,9) | pattern_linear(1000000, step=(1,0,0))"],
    ["repeating with many places", "box(9,9,9) | cut(cyl(1,9), at=[(0,0,0),(1,1,1)])"],
    ["defining a macro", "def f(x) = f(x)"],
    ["naming a part", "a = box(9,9,9)"],
    ["using a name", "wall"],
    ["using a name as a number", "box(pi, 9, 9)"],
    ["doing sums", "box(9+9, 9, 9)"],
    ["a second line", "box(9,9,9)\nbox(8,8,8)"],
    ["deleting a wall", 'box(9,9,9)\ndel("p0")'],
    ["a comment", "box(9,9,9) # hi"],
    ["a semicolon", "box(9,9,9); box(9,9,9)"],
    ["text", 'text3d("hola")'],
    ["smoothing without end", "box(9,9,9) | subsurf(levels=12)"],
    ["segments without end", "cyl(9, 9, segs=100000)"],
    ["an object's own names", "constructor(1,2,3)"],
    ["an object's own names as a step", "box(9,9,9) | __proto__(1,2,3)"],
    ["a number in letters", "box(NaN, 9, 9)"],
    ["a number with an exponent", "box(1e9, 9, 9)"],
    ["a huge number", "box(999999, 9, 9)"],
    ["a longer number", "box(9999999999, 9, 9)"],
    ["a size of zero", "box(0, 9, 9)"],
    ["a negative size", "box(-9, 9, 9)"],
    ["other letters that look the same", "bоx(9,9,9)"],
    ["a repeated argument", "cyl(9,9,axis=x,axis=y)"],
    ["an unknown axis", "cyl(9,9,axis=w)"],
    ["a sign that is not on the list, in the middle", "box(9, 9; , 9)"],
    ["half a piece", "box(9, 9"],
    ["nothing", ""],
  ])("%s", (_, text) => {
    expect(refused(text)).not.toBe("");
  });

  it("says which name is not on the list", () => {
    expect(refused("box(9,9,9) | load(1)")).toBe("«load» no está en la lista de pasos");
  });

  it("has a limit of length, count, depth and points, and the last one inside still passes", () => {
    const { chars, nodes, depth, points } = SPECIAL_LIMITS;
    const box = "box(9,9,9)";
    expect(() => parseSpecial(box + " ".repeat(chars - box.length))).not.toThrow();
    expect(refused(box + " ".repeat(chars - box.length + 1))).toMatch(/más larga/);

    const steps = (n: number) => "box(9,9,9)" + "|rot(1,1,1)".repeat(n - 1);
    expect(() => parseSpecial(steps(nodes))).not.toThrow();
    expect(refused(steps(nodes + 1))).toMatch(/formas y pasos/);

    const nested = (n: number) => "box(9,9,9)|add(".repeat(n - 1) + box + ")".repeat(n - 1);
    expect(() => parseSpecial(nested(depth))).not.toThrow();
    expect(refused(nested(depth + 1))).toMatch(/niveles/);

    const ring = (n: number) =>
      `extrude2d([${Array.from({ length: n }, (_, i) => `(${i},${i})`).join(",")}],0,5)`;
    expect(() => parseSpecial(ring(points))).not.toThrow();
    expect(refused(ring(points + 1))).toMatch(/contorno/);
  });

  it("with any text at all: refused, or written again with the words on the list", () => {
    const words =
      'box cyl cone sphere extrude2d move rot add cut intersect at axis x load for in range def a = , | ( ) [ ] - 1 90 9.5 " ; \n #'.split(
        " ",
      );
    const text = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc.array(fc.constantFrom(...words), { maxLength: 40 }).map((w) => w.join(" ")),
    );
    fc.assert(
      fc.property(text, (value) => {
        let written: string;
        try {
          written = writeSpecial(parseSpecial(value));
        } catch (error) {
          expect(error).toBeInstanceOf(SpecialRejected);
          return;
        }
        expect(
          written.replace(
            /\b(box|cyl|cone|sphere|extrude2d|move|rot|add|cut|intersect|at|axis|[xyz])\b/g,
            "",
          ),
        ).toMatch(/^[\d .,()[\]|=-]*$/);
      }),
      { numRuns: 2000 },
    );
  });
});
