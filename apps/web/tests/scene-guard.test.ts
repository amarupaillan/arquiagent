import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SceneGuard } from "../components/scene/scene-guard";

const guard = (): SceneGuard =>
  new SceneGuard({ children: createElement("p", null, "la maqueta"), onRetry: () => {} });

describe("SceneGuard", () => {
  it("muestra la maqueta mientras no falle", () => {
    expect(renderToStaticMarkup(guard().render())).toBe("<p>la maqueta</p>");
  });

  it("si la maqueta no se puede abrir, lo dice en su lugar y deja reintentar", () => {
    const broken = guard();
    broken.state = SceneGuard.getDerivedStateFromError();
    const html = renderToStaticMarkup(broken.render());
    expect(html).toContain("El plano sigue funcionando igual");
    expect(html).toContain("Volver a intentar");
    expect(html).not.toContain("la maqueta</p><");
  });
});
