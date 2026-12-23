import { describe, expect, it, vi } from "vitest";
import { holding, pictureSizeFor } from "../src/logic/native.ts";

describe("what the phone lends", () => {
  const thing = () => ({ release: vi.fn() });

  it("is given back when the work ends and when it fails", async () => {
    const [one, other] = [thing(), thing()];
    expect(await holding(async (hold) => (hold(one), hold(other), 7))).toBe(7);
    expect(one.release).toHaveBeenCalledOnce();
    expect(other.release).toHaveBeenCalledOnce();

    const third = thing();
    const fails = holding(async (hold) => {
      hold(third);
      throw new Error("no memory");
    });
    await expect(fails).rejects.toThrow("no memory");
    expect(third.release).toHaveBeenCalledOnce();
  });

  it("one that cannot be given back does not keep the others, nor hide the result", async () => {
    const [bad, good] = [thing(), thing()];
    bad.release.mockImplementation(() => {
      throw new Error("already released");
    });
    expect(await holding(async (hold) => (hold(bad), hold(good), 7))).toBe(7);
    expect(good.release).toHaveBeenCalledOnce();
  });
});

describe("the size asked to the camera", () => {
  const sizes = ["4000x3000", "4000x2252", "2592x1944", "1920x1080", "2048x1536", "640x480"];

  it("the smallest one that is enough, with the shape of the sensor", () => {
    expect(pictureSizeFor(sizes, 2_000)).toBe("2048x1536");
    expect(pictureSizeFor(sizes, 1_600)).toBe("2048x1536");
    expect(pictureSizeFor(sizes, 2_100)).toBe("2592x1944");
  });

  it("none when there is nothing to choose: the camera stays as it was", () => {
    expect(pictureSizeFor(["1920x1080", "640x480", "Photo"], 2_000)).toBeUndefined();
    expect(pictureSizeFor([], 2_000)).toBeUndefined();
  });
});
