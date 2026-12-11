import { describe, expect, it } from "vitest";

import { isSelfInvite } from "../lib/projects/forms";

// Invitar usa service_role, que no pasa por el disparador membership_guard_own: sin esta guarda,
// un admin que se invita a sí mismo cambiaría su propio rol (y podría dejar la organización sin admin).
describe("isSelfInvite", () => {
  it("detecta el propio correo, sin importar mayúsculas ni espacios", () => {
    expect(isSelfInvite("  Dueno@Techline.example ", "dueno@techline.example")).toBe(true);
  });

  it("deja invitar a otro correo", () => {
    expect(isSelfInvite("arquitecto@techline.example", "dueno@techline.example")).toBe(false);
  });

  it("sin correo propio conocido no bloquea (la guarda por id cubre ese caso)", () => {
    expect(isSelfInvite("arquitecto@techline.example", undefined)).toBe(false);
  });
});
