import { describe, expect, it } from "vitest";

import { CAN_EDIT_BACKGROUND, CAN_EDIT_PROJECTS } from "../lib/auth/roles";

// D34: el arquitecto sube y calibra fondos (project.settings), pero no crea proyectos.
// La base lo hace cumplir con RLS (supabase/tests/architect-settings.test.ts); aquí, la interfaz.
describe("permisos de la interfaz por rol (D34)", () => {
  it("el arquitecto sube el fondo y calibra la escala", () => {
    expect(CAN_EDIT_BACKGROUND).toContain("architect");
  });

  it("el arquitecto no crea proyectos", () => {
    expect(CAN_EDIT_PROJECTS).not.toContain("architect");
  });

  it("operator y admin hacen ambas cosas", () => {
    for (const role of ["operator", "admin"] as const) {
      expect(CAN_EDIT_BACKGROUND).toContain(role);
      expect(CAN_EDIT_PROJECTS).toContain(role);
    }
  });

  it("viewer no hace ninguna", () => {
    expect(CAN_EDIT_BACKGROUND).not.toContain("viewer");
    expect(CAN_EDIT_PROJECTS).not.toContain("viewer");
  });
});
