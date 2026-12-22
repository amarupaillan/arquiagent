import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SideNav } from "../components/menu/side-nav";
import { HOME_PATH } from "../lib/auth/access";
import { homeOf } from "../lib/plans/home";
import type { PlanCard } from "../lib/plans/list";
import { factsOf } from "../lib/plans/facts";
import { greeting, longDay, tintOf, when } from "../lib/plans/when";
import { kitchen } from "./stub-resolve";

let path = "/inicio";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

const now = new Date("2026-12-22T17:00:00Z"); // 14:00 en Chile
const card = (id: string, updatedAt: string, more: Partial<PlanCard> = {}): PlanCard => ({
  id,
  name: `Plano ${id}`,
  createdAt: updatedAt,
  updatedAt,
  lastSaid: null,
  version: 1,
  doc: null,
  pending: false,
  ...more,
});

describe("fechas en hora de Chile", () => {
  it("dice hoy, ayer o el día", () => {
    expect(when("2026-12-22T15:05:00Z", now)).toMatch(/^hoy, 12:05/);
    expect(when("2026-12-22T02:30:00Z", now)).toMatch(/^ayer, 23:30/);
    expect(when("2026-12-11T15:00:00Z", now)).toMatch(/^11 dic/);
  });

  it("saluda según la hora de allá y no la del servidor", () => {
    expect(greeting(new Date("2026-12-22T11:00:00Z"))).toBe("Buenos días");
    expect(greeting(now)).toBe("Buenas tardes");
    expect(greeting(new Date("2026-12-22T23:30:00Z"))).toBe("Buenas noches");
    expect(greeting(new Date("2026-12-22T04:00:00Z"))).toBe("Buenas noches");
    expect(longDay(now)).toBe("Martes, 22 de diciembre");
  });
});

describe("lo que muestra el inicio", () => {
  it("ordena por lo último que cambió, corta en cuatro y junta lo que espera una decisión", () => {
    const plans = [
      card("a", "2026-12-01T10:00:00Z", { pending: true }),
      card("b", "2026-12-20T10:00:00Z", { lastSaid: "corre la puerta" }),
      card("c", "2026-12-21T10:00:00Z", { pending: true }),
      card("d", "2026-12-10T10:00:00Z"),
      card("e", "2026-12-12T10:00:00Z", { lastSaid: "agrega un mesón" }),
    ];
    const home = homeOf(plans);
    expect(home.recent.map((plan) => plan.id)).toEqual(["c", "b", "e", "d"]);
    expect(home.toDecide.map((plan) => plan.id)).toEqual(["c", "a"]);
    expect(home.said.map((plan) => plan.id)).toEqual(["b", "e"]);
    expect(plans[0]?.id).toBe("a");
  });

  it("da datos del plano, y no inventa los que faltan", () => {
    const facts = factsOf(card("a", now.toISOString(), { doc: kitchen(), version: 3 }));
    expect(facts.text[0]).toBe("Versión 3");
    expect(facts.drawing).not.toBeNull();
    const empty = factsOf(card("b", now.toISOString()));
    expect(empty.drawing).toBeNull();
    expect(empty.text).toEqual(["Versión 1"]);
  });

  it("cada plano conserva siempre el mismo color", () => {
    expect(tintOf("plano-1")).toBe(tintOf("plano-1"));
    const tints = new Set(Array.from({ length: 40 }, (_, index) => tintOf(`plano-${index}`)));
    expect(tints.size).toBe(5);
  });
});

describe("menú lateral", () => {
  const render = (canDraw = true) =>
    renderToStaticMarkup(
      createElement(SideNav, {
        canDraw,
        who: "Arquitecto",
        plans: [{ id: "p1", name: "Cocina <b>Lomas</b>", tint: "a" as const }],
      }),
    );
  beforeEach(() => {
    path = "/inicio";
  });

  it("marca una sola página como la actual", () => {
    expect(render().match(/aria-current="page"/g)).toHaveLength(1);
    path = "/planos/nuevo";
    expect(render()).toMatch(
      /href="\/planos"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/planos"/,
    );
  });

  it("todas las secciones se pueden abrir, y ninguna queda como pendiente", () => {
    const html = render();
    for (const [href, name] of [
      ["inicio", "Inicio"],
      ["planos", "Mis planos"],
      ["levantamientos", "Levantamientos"],
      ["libreria", "Librería"],
      ["renders", "Renders"],
      ["entregas", "Entregas"],
      ["papelera", "Papelera"],
      ["aprendido", "Lo que aprendí"],
    ]) {
      expect(html).toContain(`href="/${href}"`);
      expect(html).toContain(name);
    }
    expect(html).not.toContain("Próximamente");
  });

  it("los renders son solo de quien dibuja; lo demás lo ven todos", () => {
    expect(render(false)).not.toContain('href="/renders"');
    expect(render(false)).toContain('href="/papelera"');
    expect(render(false)).toContain('href="/entregas"');
  });

  it("una página de adentro marca su sección, y un nombre parecido no", () => {
    path = "/levantamientos/123";
    expect(render()).toMatch(/<a(?=[^>]*aria-current="page")(?=[^>]*href="\/levantamientos")/);
    path = "/planos-viejos";
    expect(render()).not.toContain('aria-current="page"');
  });

  it("a quien solo mira no le ofrece crear, y los nombres salen escapados", () => {
    expect(render()).toContain('href="/planos/nuevo"');
    expect(render(false)).not.toContain('href="/planos/nuevo"');
    expect(render()).toContain("Cocina &lt;b&gt;Lomas");
  });
});

it("al ingresar se llega al inicio", () => {
  expect(HOME_PATH).toBe("/inicio");
});
