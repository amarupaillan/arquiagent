import { describe, expect, it } from "vitest";

import { accessRedirect, loginNotice, NO_ACCESS_PATH, proxyRedirect } from "../lib/auth/access";

describe("accessRedirect", () => {
  it("sin sesión manda a ingresar", () => {
    expect(accessRedirect({ hasUser: false, hasMembership: false })).toBe("/ingresar");
  });

  it("con sesión y sin membresía manda a la página sin acceso (no a ingresar: eso era un bucle)", () => {
    expect(accessRedirect({ hasUser: true, hasMembership: false })).toBe(NO_ACCESS_PATH);
  });

  it("con sesión y membresía no redirige", () => {
    expect(accessRedirect({ hasUser: true, hasMembership: true })).toBeNull();
  });
});

describe("proxyRedirect", () => {
  it("sin sesión, una ruta privada lleva a ingresar con next", () => {
    expect(proxyRedirect({ hasUser: false, pathname: "/proyectos", search: "?a=1" })).toBe(
      "/ingresar?next=%2Fproyectos%3Fa%3D1",
    );
  });

  it("sin sesión, la página sin acceso también pide ingresar", () => {
    expect(proxyRedirect({ hasUser: false, pathname: NO_ACCESS_PATH, search: "" })).toBe(
      "/ingresar?next=%2Fsin-acceso",
    );
  });

  it.each(["/ingresar", "/recuperar", "/restablecer", "/auth/callback", "/auth/salir"])(
    "sin sesión, %s es pública",
    (pathname) => {
      expect(proxyRedirect({ hasUser: false, pathname, search: "" })).toBeNull();
    },
  );

  it("con sesión, ingresar lleva a proyectos", () => {
    expect(proxyRedirect({ hasUser: true, pathname: "/ingresar", search: "" })).toBe("/proyectos");
  });

  it("con sesión, la página sin acceso no redirige (se puede cerrar sesión desde ahí)", () => {
    expect(proxyRedirect({ hasUser: true, pathname: NO_ACCESS_PATH, search: "" })).toBeNull();
  });
});

describe("loginNotice", () => {
  it("explica un enlace inválido o vencido", () => {
    expect(loginNotice("enlace")).toMatch(/enlace no es válido o ya venció/);
  });

  it("no muestra nada para otros valores", () => {
    expect(loginNotice(undefined)).toBeNull();
    expect(loginNotice("<script>")).toBeNull();
  });
});
