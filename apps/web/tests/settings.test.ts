import { describe, expect, it } from "vitest";

import { readProjectSettings } from "../lib/projects/settings";

describe("readProjectSettings", () => {
  it("keeps seed keys and reads a valid background", () => {
    const settings = readProjectSettings({
      scale: "1:50",
      tolerance_mm: 1,
      background: {
        type: "pdf",
        path: "org/proj/background.pdf",
        name: "plano.pdf",
        width: 600,
        height: 400,
        unit: "pt",
      },
    });
    expect(settings.background?.type).toBe("pdf");
    expect(settings).toHaveProperty("scale", "1:50");
  });

  it("returns empty settings instead of trusting a malformed value", () => {
    expect(readProjectSettings({ background: { type: "video" } })).toEqual({});
    expect(readProjectSettings(null)).toEqual({});
    expect(readProjectSettings("texto")).toEqual({});
  });
});
