import { beforeEach, describe, expect, it, vi } from "vitest";

import { WHOLE } from "../../lib/imports/contract";
import { readCadFileKept } from "../../lib/imports/read-kept";

const read = vi.hoisted(() => vi.fn(async () => ({ pieces: [] as string[] })));
vi.mock("../../lib/imports/read-file", () => ({ readCadFile: read }));

describe("readCadFileKept", () => {
  beforeEach(() => read.mockClear());

  it("reads the same file with the same request only once", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const first = (await readCadFileKept(bytes, "pdf", WHOLE)) as unknown as { pieces: string[] };
    first.pieces.push("changed by the caller");
    expect(await readCadFileKept(bytes, "pdf", WHOLE)).toEqual({ pieces: [] });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reads again for another file or another request", async () => {
    const bytes = new Uint8Array([4, 5, 6]);
    await readCadFileKept(bytes, "pdf", WHOLE);
    await readCadFileKept(new Uint8Array([4, 5, 7]), "pdf", WHOLE);
    await readCadFileKept(bytes, "pdf", { ...WHOLE, scale: { mm_per_unit: 2 } } as never);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("does not keep a failed reading", async () => {
    const bytes = new Uint8Array([8]);
    read.mockRejectedValueOnce(new Error("no"));
    await expect(readCadFileKept(bytes, "pdf", WHOLE)).rejects.toThrow("no");
    await readCadFileKept(bytes, "pdf", WHOLE);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
