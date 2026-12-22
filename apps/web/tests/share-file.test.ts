import { describe, expect, it } from "vitest";

import { fileNameOf, shareFile } from "../components/menu/share-file";

const file = new File(["x"], "cocina-v3.pdf", { type: "application/pdf" });
const failing = (name: string) => ({
  canShare: () => true,
  share: async () => {
    throw new DOMException("no", name);
  },
});

describe("compartir un archivo", () => {
  it("usa el nombre que puso el servidor", () => {
    expect(fileNameOf('inline; filename="cocina-v3.pdf"', "plano")).toBe("cocina-v3.pdf");
    expect(fileNameOf(null, "plano")).toBe("plano");
    expect(fileNameOf('inline; filename="../a.pdf"', "plano")).toBe("plano");
  });

  it("manda el archivo al menú del equipo", async () => {
    const sent: ShareData[] = [];
    const result = await shareFile(file, {
      canShare: () => true,
      share: async (data) => {
        sent.push(data);
      },
    });
    expect(result).toBe("shared");
    expect(sent).toEqual([{ files: [file] }]);
  });

  it("distingue cancelar, tener que tocar de nuevo y no poder", async () => {
    expect(await shareFile(file, failing("AbortError"))).toBe("cancelled");
    expect(await shareFile(file, failing("InvalidStateError"))).toBe("cancelled");
    expect(await shareFile(file, failing("NotAllowedError"))).toBe("tap-again");
    expect(await shareFile(file, failing("DataError"))).toBe("unsupported");
    expect(await shareFile(file, { canShare: () => false, share: async () => {} })).toBe(
      "unsupported",
    );
    expect(await shareFile(file, {})).toBe("unsupported");
  });
});
