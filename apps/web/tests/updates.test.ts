import { describe, expect, it } from "vitest";

import { updatedExactlyOne } from "../lib/projects/updates";

describe("updatedExactlyOne", () => {
  it("accepts exactly one returned row", () => {
    expect(updatedExactlyOne([{ id: "p1" }])).toBe(true);
  });

  it("rejects zero rows, which RLS returns without an error", () => {
    expect(updatedExactlyOne([])).toBe(false);
    expect(updatedExactlyOne(null)).toBe(false);
    expect(updatedExactlyOne(undefined)).toBe(false);
  });

  it("rejects more than one row", () => {
    expect(updatedExactlyOne([{ id: "a" }, { id: "b" }])).toBe(false);
  });
});
