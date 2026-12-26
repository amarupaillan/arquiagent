import { AiError, type ObjectRequest } from "@arquiagent/ai-adapter";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  answering,
  naming,
  previewOf,
  suggestedNames,
  withListedNames,
} from "../../components/plan/import/edits";
import { ColumnChoice, ListButton, ListReport } from "../../components/plan/import/list-button";
import { Changes, NO_CHANGES } from "../../lib/imports/changes";
import { readList } from "../../lib/imports/code-list";
import {
  type CodeList,
  listedName,
  matchList,
  tidyCode,
  withColumn,
} from "../../lib/imports/code-names";
import type { ImportPiece, LooseText, Reading } from "../../lib/imports/contract";
import { reading } from "./fixture";

vi.mock("server-only", () => ({}));
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const equipment = (id: string, ...clues: string[]): ImportPiece => ({
  id,
  kind: "equipment",
  name: `Equipo ${clues.join(" + ")}`,
  sure: "assumed",
  why: "¿Qué es?",
  clues,
});
const listOf = (items: Record<string, string>, over: Partial<CodeList> = {}): CodeList => ({
  items: Object.entries(items).map(([code, name]) => ({ code, name })),
  unclear: [],
  columns: [],
  details: [],
  photo: false,
  ...over,
});
const loose: LooseText = { kind: "code", subject: "K200", text: "¿Cuál es?", at: [[1, 1]] };

describe("cruzar el listado con el plano", () => {
  it("nombra los que calzan y dice lo que sobra y lo que falta", () => {
    const pieces = [equipment("a", "K23"), equipment("b", "K23"), equipment("c", "M5")];
    const list = listOf({ K23: "Mesón", K200: "Campana", K99: "Horno" });
    expect(matchList(pieces, [loose], list)).toEqual({
      names: [
        { id: "a", name: "Mesón" },
        { id: "b", name: "Mesón" },
      ],
      missing: ["M5"],
      unused: ["K99"],
    });
  });

  it("con varios códigos juntos, solo si se saben todos", () => {
    const list = listOf({ K1: "Mesón", K2: "Lavadero" });
    const pieces = [equipment("a", "K1", "K2"), equipment("b", "K1", "K3")];
    expect(matchList(pieces, [], list).names).toEqual([{ id: "a", name: "Mesón + Lavadero" }]);
  });

  it("un número sin letra vale para todas las zonas, y el código completo manda", () => {
    const list = listOf({ "5": "Estante", M5: "Rejilla" }, { unclear: ["R5"] });
    expect([listedName("K5", list), listedName("M5", list)]).toEqual(["Estante", "Rejilla"]);
    expect([listedName("R5", list), listedName("K5a", list)]).toEqual([null, null]);
    expect(tidyCode("k23")).toBe("K23");
    expect([tidyCode("K-023 A"), tidyCode("023"), tidyCode("total")]).toEqual(["K23a", "23", null]);
  });

  const withEquipment = (...codes: string[]) => {
    const base = reading({ questions: [loose] });
    codes.forEach((code, index) => {
      const id = `k${index + 1}`;
      base.pieces.push(equipment(id, code));
      base.ops.push({
        op: "equipment.place",
        id,
        label: `Equipo ${code}`,
        position: { x: 2000 + 700 * index, y: 1800 },
        rotation: 0,
        footprint: { w: 600, d: 600 },
      });
    });
    return base;
  };
  const labels = (base: Reading, changes: Changes) =>
    Object.fromEntries(
      Object.entries(previewOf(base, changes).doc.equipment).map(([id, item]) => [id, item.label]),
    );

  it("lo del listado queda resuelto; lo de una foto, por revisar; lo escrito a mano no se pisa", () => {
    const base = withEquipment("K23", "K23");
    const mine = naming(NO_CHANGES, "k1", "Mesa de apoyo");
    const left = (photo: boolean) => {
      const changes = withListedNames(base, mine, listOf({ K23: "Mesón" }, { photo }));
      expect(labels(base, changes)).toMatchObject({ k1: "Mesa de apoyo", k2: "Mesón" });
      return previewOf(base, changes).doubts.map(({ id }) => id);
    };
    expect(left(false)).toEqual(["e1"]);
    expect(left(true)).toEqual(["e1", "k2"]);
  });

  it("un segundo listado reemplaza al primero, salvo lo escrito a mano", () => {
    const base = withEquipment("K1", "K2", "K3");
    const first = withListedNames(
      base,
      NO_CHANGES,
      listOf({ K1: "Rational", K2: "Fagor", K3: "Horno" }),
    );
    const mine = naming(first, "k2", "Freidora");
    const second = withListedNames(base, mine, listOf({ K1: "Horno mixto", K2: "Plancha" }));
    // K3 no viene en el nuevo: vuelve a preguntarse.
    expect(labels(base, second)).toMatchObject({
      k1: "Horno mixto",
      k2: "Freidora",
      k3: "Equipo K3",
    });
    expect(previewOf(base, second).doubts.map(({ id }) => id)).toEqual(["e1", "k3"]);
    expect(Changes.safeParse(second).success).toBe(true);
  });

  it("también cambia lo que nombró al contestar una pregunta, si no lo eligió la persona", () => {
    const base = withEquipment();
    const added = answering(NO_CHANGES, loose, { as: "missing" });
    const first = withListedNames(base, added, listOf({ K200: "Rational" }));
    expect(labels(base, first)["q1-1"]).toBe("Rational");
    const second = withListedNames(base, first, listOf({ K200: "Campana" }));
    expect(labels(base, second)["q1-1"]).toBe("Campana");
    // Su medida es inventada: con nombre o sin nombre, sigue por revisar.
    expect(previewOf(base, second).doubts.map(({ id }) => id)).toContain("q1-1");
    const chosen = answering(NO_CHANGES, loose, { as: "missing", name: "Extractor" });
    expect(labels(base, withListedNames(base, chosen, listOf({ K200: "Campana" })))["q1-1"]).toBe(
      "Extractor",
    );
  });

  it("si duda, pregunta cuál columna es el nombre y usa la que se elige", () => {
    const column = (title: string, name: string) => ({
      title,
      items: [{ code: "K61", name }],
      unclear: [],
    });
    const list = listOf(
      {},
      { columns: [column("", "Rational"), column("Detalle", "Horno mixto")] },
    );
    const html = renderToStaticMarkup(
      createElement(ColumnChoice, { list, onPick: () => undefined }),
    );
    for (const text of ["¿Cuál de estas", "K61: Rational", "Detalle", "K61: Horno mixto"]) {
      expect(html).toContain(text);
    }
    expect(withColumn(list, 1)).toEqual(listOf({ K61: "Horno mixto" }));
  });

  it("para un código suelto ofrece primero lo que dice el listado", () => {
    expect(suggestedNames(["K200"], [], NO_CHANGES, listOf({ K200: "Campana mural" }))[0]).toBe(
      "Campana mural",
    );
  });

  it("cuenta el resultado en palabras simples", () => {
    const list = listOf({ K99: "Horno" }, { unclear: ["K7"] });
    const listed = matchList([equipment("a", "M5")], [], list);
    const html = renderToStaticMarkup(createElement(ListReport, { list, listed, wrong: [] }));
    expect(html).toContain("no calzó con ningún equipo");
    for (const code of ["M5", "K99", "K7"]) expect(html).toContain(code);
  });
});

describe("la ficha de equipos en la pantalla", () => {
  const show = (over: Partial<Parameters<typeof ListButton>[0]>): string =>
    renderToStaticMarkup(
      createElement(ListButton, {
        list: null,
        listed: null,
        wrong: [],
        inPlan: null,
        onList: () => undefined,
        ...over,
      }),
    );

  it("ofrece la que viene en la misma hoja y no la usa sola", () => {
    const html = show({ inPlan: listOf({ "1": "Horno", "2": "Mesón" }) });
    expect(html).toContain("Encontré una ficha en esta misma hoja, con 2 equipos.");
    expect(html.replaceAll("<!-- -->", "")).toContain("<li>1: Horno</li><li>2: Mesón</li>");
    expect(html).toContain("Usar esa ficha");
    expect(show({})).not.toContain("Usar esa ficha");
  });

  it("dice las cantidades que no cuadran", () => {
    const list = listOf({ "10": "Mesón" });
    const listed = matchList([equipment("a", "10")], [], list);
    const html = show({ list, listed, wrong: [{ code: "10", name: "Mesón", sheet: 4, plan: 1 }] });
    expect(html.replaceAll("<!-- -->", "")).toContain(
      "10, Mesón: la ficha dice 4 y en el plano hay 1.",
    );
  });
});

describe("la foto del listado", () => {
  const ai = (reply: () => unknown) => {
    const asked: ObjectRequest[] = [];
    const generateObject = async (request: ObjectRequest) => {
      asked.push(request);
      return { output: reply() };
    };
    return { asked, config: { model: "modelo", ai: { generateObject } } };
  };

  it("ordena los códigos, descarta lo que no lo es y no elige entre dos nombres", async () => {
    const { asked, config } = ai(() => ({
      items: [
        { code: "K-23", name: " Mesón " },
        { code: "Total", name: "12" },
        { code: "K7", name: "Horno" },
        { code: "K7", name: "Campana" },
      ],
    }));
    expect(await readList(Uint8Array.of(1), "photo", config)).toEqual({
      items: [{ code: "K23", name: "Mesón" }],
      unclear: ["K7"],
      columns: [],
      details: [],
      photo: true,
    });
    expect(asked[0]?.image).toEqual({ mediaType: "image/jpeg", base64: "AQ==" });
  });

  it("sin IA, o si falla, lo dice", async () => {
    await expect(readList(Uint8Array.of(1), "photo", null)).rejects.toThrow("Falta conectar la IA");
    const { config } = ai(() => {
      throw new AiError("UPSTREAM", "x");
    });
    await expect(readList(Uint8Array.of(1), "photo", config)).rejects.toThrow("no pudo leer");
  });
});
