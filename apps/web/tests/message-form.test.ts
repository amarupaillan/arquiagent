import { describe, expect, it } from "vitest";

import {
  defaultPlanName,
  PHOTO_MAX_BYTES,
  readMessageForm,
  SAID_MAX,
} from "../lib/plans/message-form";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
const form = (fields: Record<string, string | Blob>): FormData => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
};
const photo = (bytes: number[], type = "image/jpeg") => new Blob([new Uint8Array(bytes)], { type });

describe("lo que manda la pantalla", () => {
  it("acepta foto con explicación y recorta los espacios", async () => {
    const result = await readMessageForm(
      form({ said: "  es una cocina ", name: " Las Lomas ", photo: photo(JPEG) }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        said: "es una cocina",
        name: "Las Lomas",
        photo: new Uint8Array(JPEG),
        seen: null,
        plan: null,
        answers: null,
        about: [],
      },
    });
  });

  it("acepta qué plano tenía en pantalla, pero no un plano con cualquier id", async () => {
    const plan = "00000000-0000-4000-8000-000000000001";
    const result = await readMessageForm(form({ said: "corre la puerta", seen: "a|b", plan }));
    expect(result).toMatchObject({ ok: true, value: { seen: "a|b", plan } });
    expect(await readMessageForm(form({ said: "hola", plan: "../otro" }))).toEqual({
      ok: false,
      message: "Ese plano no existe.",
    });
  });

  it("acepta a qué propuesta responde, solo si es un id", async () => {
    const answers = "00000000-0000-4000-8000-000000000002";
    expect(await readMessageForm(form({ said: "Derecha", answers }))).toMatchObject({
      ok: true,
      value: { answers },
    });
    expect((await readMessageForm(form({ said: "Derecha", answers: "otra" }))).ok).toBe(false);
  });

  it("acepta de qué piezas habla, hasta donde un id puede ser", async () => {
    const data = form({ said: "sácale las patas" });
    data.append("about", "e1");
    data.append("about", "e2");
    expect(await readMessageForm(data)).toMatchObject({ ok: true, value: { about: ["e1", "e2"] } });
    expect((await readMessageForm(form({ said: "hola", about: "e".repeat(200) }))).ok).toBe(false);
  });

  it("acepta solo texto o solo foto, pero no nada", async () => {
    expect((await readMessageForm(form({ said: "corre la puerta" }))).ok).toBe(true);
    expect((await readMessageForm(form({ photo: photo(JPEG) }))).ok).toBe(true);
    expect((await readMessageForm(form({ said: "   " }))).ok).toBe(false);
    expect((await readMessageForm(form({ photo: photo([]) }))).ok).toBe(false);
  });

  it("mira el contenido de la foto, no lo que dice ser", async () => {
    const html = [...new TextEncoder().encode("<script>alert(1)</script>")];
    expect(await readMessageForm(form({ photo: photo(html) }))).toEqual({
      ok: false,
      message: "Ese archivo no es una foto que pueda leer.",
    });
  });

  it("rechaza lo demasiado grande", async () => {
    const heavy = new Blob([new Uint8Array(JPEG), new Uint8Array(PHOTO_MAX_BYTES)]);
    expect((await readMessageForm(form({ photo: heavy }))).ok).toBe(false);
    expect((await readMessageForm(form({ said: "a".repeat(SAID_MAX + 1) }))).ok).toBe(false);
  });
});

it("pone un nombre por defecto con la hora de Chile", () => {
  expect(defaultPlanName(new Date("2026-12-12T01:40:00Z"))).toMatch(
    /^Croquis del 11.dic\.?, 22:40$/,
  );
});
