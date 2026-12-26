import { describe, expect, it, vi } from "vitest";

import { cotaMm } from "../lib/section/cota.ts";
import { photoIsOn, proposalOfPhoto, type Seen, seeSection } from "../lib/section/read-photo.ts";

vi.mock("server-only", () => ({}));

const seen = (ceiling: Seen["ceiling"], ...heights: [Seen["heights"][number]["at"], string][]) => ({
  is_section: true,
  ceiling,
  heights: heights.map(([at, written]) => ({ at, written })),
});

describe("la cota escrita", () => {
  it("se convierte en el código, y si cabe de dos formas o de ninguna no vale", () => {
    expect(
      ["2,40", "240", "2400", "h=2.4 m", "240 cm", "3,60 aprox", "90", "alto"].map(cotaMm),
    ).toEqual([2400, 2400, 2400, 2400, 2400, null, null, null]);
  });
});

describe("la foto de un corte, con respuestas grabadas", () => {
  it("propone lo que las cotas y la línea dicen", () => {
    expect(proposalOfPhoto(seen("level", ["left", "2,40"]))).toMatchObject({
      form: { kind: "flat", h: 2400 },
    });
    expect(proposalOfPhoto(seen("sloped", ["left", "2,40"], ["right", "3,00"]))).toMatchObject({
      form: { kind: "slope", from: 2400, to: 3000 },
    });
    const gable = seen("gable", ["left", "240"], ["middle", "320"], ["right", "240"]);
    expect(proposalOfPhoto(gable)).toMatchObject({ form: { kind: "gable", top: 3200 } });
    expect(proposalOfPhoto({ ...gable, ceiling: "vault" })).toMatchObject({
      form: { kind: "vault" },
    });
  });

  it("pregunta si falta una cota, no la entiende o no es un corte", () => {
    const text = (of: Seen): string => {
      const found = proposalOfPhoto(of);
      return found.kind === "question" ? found.text : "";
    };
    expect(text(seen("gable", ["left", "2,40"], ["right", "2,80"]))).toContain("no veo una línea");
    expect(text(seen("level", ["left", "3,60 aprox"]))).toContain("«3,60 aprox»");
    expect(text(seen("unclear", ["left", "2,40"]))).toContain("No veo claro");
    expect(text({ ...seen("level"), is_section: false })).toContain("no parece un corte");
  });

  it("pregunta si la forma que se ve y las cotas se contradicen", () => {
    const equal: [Seen["heights"][number]["at"], string][] = [
      ["left", "2,40"],
      ["right", "2,40"],
    ];
    const three: typeof equal = [...equal, ["middle", "2,40"]];
    for (const of of [
      seen("sloped", ...equal),
      seen("gable", ...three),
      seen("vault", ...three),
      seen("level", ["left", "2,40"], ["middle", "3,20"], ["right", "2,40"]),
    ]) {
      expect(proposalOfPhoto(of).kind, of.ceiling).toBe("question");
    }
  });

  it("manda la foto y entiende la respuesta", async () => {
    const answer = seen("level", ["left", "2,40"]);
    const generateObject = vi.fn().mockResolvedValue({ output: answer });
    const image = new Uint8Array([0xff, 0xd8]);
    await expect(
      seeSection(image, "image/jpeg", { ai: { generateObject }, model: "m" }),
    ).resolves.toEqual(answer);
    expect(generateObject.mock.calls[0]![0]).toMatchObject({
      toolName: "read_section",
      image: { mediaType: "image/jpeg" },
    });
  });

  it("está apagada si no se enciende, y en la demostración sin IA real", () => {
    expect(photoIsOn({})).toBe(false);
    expect(photoIsOn({ NEXT_PUBLIC_AI_SECTION_PHOTO: "1" })).toBe(true);
    expect(photoIsOn({ NEXT_PUBLIC_AI_SECTION_PHOTO: "1", ARQUIAGENT_DEMO: "1" })).toBe(false);
  });
});
