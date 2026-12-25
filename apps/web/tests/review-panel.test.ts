import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReviewPanel } from "../components/plan/review-panel";

const panel = (pending: boolean): string =>
  renderToStaticMarkup(
    createElement(ReviewPanel, { findings: [], picked: null, onPick: () => undefined, pending }),
  );

describe("el panel de la revisión", () => {
  it("no dice que no hay nada mientras todavía está revisando", () => {
    expect(panel(true)).toContain("Revisando…");
    expect(panel(true)).not.toContain("No encontré nada");
    expect(panel(false)).toContain("No encontré nada que corregir.");
  });
});
