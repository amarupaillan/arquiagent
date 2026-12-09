import { describe, expect, it } from "vitest";

import { readProjectSettings } from "../lib/projects/settings";

describe("readProjectSettings", () => {
  it("keeps seed keys and reads a valid background", () => {
    const settings = readProjectSettings({
      escala: "1:50",
      tolerancia_mm: 1,
      fondo: {
        tipo: "pdf",
        ruta: "org/proj/fondo.pdf",
        nombre: "plano.pdf",
        ancho: 600,
        alto: 400,
        unidad: "pt",
      },
    });
    expect(settings.fondo?.tipo).toBe("pdf");
    expect(settings).toHaveProperty("escala", "1:50");
  });

  it("returns empty settings instead of trusting a malformed value", () => {
    expect(readProjectSettings({ fondo: { tipo: "video" } })).toEqual({});
    expect(readProjectSettings(null)).toEqual({});
    expect(readProjectSettings("texto")).toEqual({});
  });
});
