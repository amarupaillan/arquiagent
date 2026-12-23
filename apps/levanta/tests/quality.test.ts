import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { difference, edgeWidth, type Grey, judge, LIMITS, toGrey } from "../src/logic/quality.ts";

const [width, height] = [120, 160];

/** A made-up kitchen: tiles, a dark oven and a clear window. */
function kitchen(shift = 0): Grey {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x + shift;
      const tile = u % 20 < 2 || y % 20 < 2 ? 110 : 150;
      const oven = u > 30 && u < 70 && y > 70 && y < 130;
      const window = u > 85 && u < 110 && y > 20 && y < 60;
      data[y * width + x] = oven ? 55 : window ? 235 : tile;
    }
  }
  return { width, height, data };
}
const map = (photo: Grey, change: (value: number, i: number) => number): Grey => ({
  ...photo,
  data: photo.data.map(change),
});
/** What a hand that shakes does: every point is smeared along a line. */
function smeared(photo: Grey, by: number, dx: number, dy: number): Grey {
  return map(photo, (_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    let sum = 0;
    for (let k = 0; k < by; k++) {
      sum += photo.data[
        Math.min(height - 1, y + k * dy) * width + Math.min(width - 1, x + k * dx)
      ] as number;
    }
    return sum / by;
  });
}

describe("bad photos (AC-D3)", () => {
  it("keeps a good one", () => expect(judge(kitchen(), null, 0)).toBeNull());

  it("dark", () => {
    expect(
      judge(
        map(kitchen(), (v) => v / 6),
        null,
        0,
      ),
    ).toBe("dark");
    expect(
      judge(
        map(kitchen(), (v) => v / 2),
        null,
        0,
      ),
    ).toBeNull();
  });

  it("burnt: a lot of plain white, not one window", () => {
    expect(
      judge(
        map(kitchen(), (v, i) => (i < width * height * 0.5 ? 255 : v)),
        null,
        0,
      ),
    ).toBe("burnt");
    expect(
      judge(
        map(kitchen(), (v, i) => (i < width * height * 0.2 ? 255 : v)),
        null,
        0,
      ),
    ).toBeNull();
  });

  it.each([
    ["sideways", 1, 0],
    ["up and down", 0, 1],
  ])("blurry %s", (_, dx, dy) => {
    expect(judge(smeared(kitchen(), 8, dx, dy), null, 0)).toBe("blurry");
    expect(judge(smeared(kitchen(), 2, dx, dy), null, 0)).toBeNull();
  });

  it("blurry because the phone was turning fast, even if the copy looks sharp", () => {
    expect(judge(kitchen(), null, LIMITS.turning + 1)).toBe("blurry");
    expect(judge(kitchen(), null, LIMITS.turning - 1)).toBeNull();
  });

  it("a smooth wall is not a blurry photo", () => {
    const wall = map(kitchen(), () => 150);
    expect(edgeWidth(wall)).toBeNull();
    expect(judge(wall, null, 0)).toBeNull();
  });

  it("nor is a corner between two plain walls, straight or slanted, or a soft shadow", () => {
    const corner = (slope: number) =>
      map(kitchen(), (_, i) => (i % width < 60 + Math.floor(i / width) * slope ? 110 : 160));
    for (const slope of [0, 0.05, 0.4]) expect(judge(corner(slope), null, 0)).toBeNull();
    expect(judge(smeared(corner(0), 8, 1, 0), null, 0)).toBe("blurry");
    const shadow = map(
      corner(0),
      (v, i) => v - Math.min(60, Math.max(0, Math.floor(i / width) - 60) * 3),
    );
    expect(judge(shadow, null, 0)).toBeNull();
  });

  it("less contrast is not less sharp", () => {
    const soft = map(kitchen(), (v) => 120 + (v - 120) / 3);
    expect(judge(soft, null, 0)).toBeNull();
  });

  it("almost the same as the last one, also with noise", () => {
    const noisy = map(kitchen(), (v, i) => Math.max(0, Math.min(255, v + ((i * 7919) % 9) - 4)));
    expect(judge(noisy, kitchen(), 0)).toBe("same");
    expect(judge(kitchen(12), kitchen(), 0)).toBeNull();
    expect(difference(kitchen(), kitchen())).toBe(0);
  });

  it("says a single thing: the light goes first", () => {
    const dark = map(smeared(kitchen(), 8, 1, 0), (v) => v / 6);
    expect(judge(dark, dark, 200)).toBe("dark");
  });

  it("reads the pixels of a real JPEG", () => {
    const rgba = new Uint8Array(width * height * 4);
    kitchen().data.forEach((v, i) => rgba.set([v, v, v, 255], i * 4));
    const file = jpeg.encode({ width, height, data: rgba }, 85).data;
    const back = jpeg.decode(file, { useTArray: true, formatAsRGBA: true });
    const grey = toGrey(back.data, back.width, back.height);
    expect(difference(grey, kitchen())).toBeLessThan(2);
    expect(judge(grey, null, 0)).toBeNull();
  });
});
