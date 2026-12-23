import { expect, it } from "vitest";

import { scrub, textCarries, urlCarries } from "../../../lib/library/portal/leak";

it("reconoce la clave en una dirección, sin confundir palabras comunes", () => {
  const at = (path: string, password: string) =>
    urlCarries(new URL(path, "https://portal.example.com"), password);
  expect(at("/a?p=S%C3%A9+creta%2F1", "Sé creta/1")).toBe(true);
  expect(at("/x/Secreta123/y", "Secreta123")).toBe(true);
  expect(at("/ingreso?k=portal", "portal")).toBe(true);
  // El nombre del sitio y una palabra del catálogo no son la clave.
  expect(at("/ingreso", "portal")).toBe(false);
  expect(at("/marca-prueba/horno", "prueba")).toBe(false);
  expect(textCarries("Marca de prueba", "prueba")).toBe(false);
  expect(scrub("[a](https://x.com/?k=Secreta123) y Secreta123", "Secreta123")).toBe("[a]() y •••");
});
