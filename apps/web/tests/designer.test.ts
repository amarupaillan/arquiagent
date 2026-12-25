import { isLocked } from "@arquiagent/ops-schema";
import { pieceView } from "@arquiagent/scene-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { onlyPiece } from "../components/designer/piece";
import { forPart } from "../components/designer/said";
import { PartCard } from "../components/plan/component-sheet";
import { kitchen } from "./understand/fixture";

const shelving = () => {
  const doc = kitchen();
  Object.assign(doc.equipment.e2!, { label: "Estantería", height: 1800, rotation: 90 });
  return doc;
};

describe("el diseñador", () => {
  it("muestra la pieza sola, al centro y sin girar, sin tocar el plano", () => {
    const doc = shelving();
    const alone = onlyPiece(doc, "e2");
    expect(Object.keys(alone.equipment)).toEqual(["e2"]);
    expect(Object.keys(alone.walls)).toEqual([]);
    expect(alone.equipment.e2).toMatchObject({ position: { x: 0, y: 0 }, rotation: 0 });
    expect(doc.equipment.e2!.rotation).toBe(90);
    expect(isLocked(alone.equipment.e2!)).toBe(false);
    expect(pieceView(alone, "e2", "front")!.box.w).toBe(doc.equipment.e2!.footprint.w);
  });

  it("la repisa tocada trae sus casillas, entre ellas la altura", () => {
    const html = renderToStaticMarkup(
      createElement(PartCard, {
        doc: shelving(),
        id: "e2",
        part: "shelf_2",
        disabled: false,
        onCommand: () => undefined,
      }),
    );
    expect(html).toContain("altura");
    expect(html).toContain("Material");
  });

  it("con una parte tocada, las órdenes y lo que nombra otra cosa pasan tal cual", () => {
    const doc = shelving();
    for (const said of [
      "deshacer",
      "Deshazlo",
      "está bien",
      "saca una foto",
      "agranda la estantería a 2 metros",
      "la pata más gruesa",
      "agrega un cajón",
      "pon el piso de madera",
      "ponle un separador a la estantería",
      "súbele a la pata",
    ]) {
      expect(forPart(said, doc, "la repisa 2")).toBe(said);
    }
  });

  it("y lo que es de la parte va con su nombre", () => {
    const doc = shelving();
    for (const said of [
      "de rejilla",
      "súbela 10 cm",
      "bájala al nivel de abajo",
      "pégala al borde",
      "arrímala al lateral",
      "bórrala",
      "la repisa más abajo",
      "a 30 cm del piso",
      "a ras de la pata",
      "ponle un borde de 3 cm",
      "ponle un gancho",
      "súbela hasta la estantería de al lado",
      "sepárala 10 cm de la pared",
    ]) {
      expect(forPart(said, doc, "la repisa 2")).toBe(`la repisa 2: ${said}`);
    }
  });
});
