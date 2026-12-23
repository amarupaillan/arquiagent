import { AiError, type ObjectRequest } from "@arquiagent/ai-adapter";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { naming, suggestedNames, withProposedNames } from "../../components/plan/import/edits";
import { ListReport } from "../../components/plan/import/list-button";
import { NO_CHANGES, toReview } from "../../lib/imports/changes";
import { readList } from "../../lib/imports/code-list";
import { type CodeList, listedName, matchList, tidyCode } from "../../lib/imports/code-names";
import type { ImportPiece, LooseText } from "../../lib/imports/contract";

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
    expect([tidyCode("K-023 A"), tidyCode("023"), tidyCode("total")]).toEqual(["K23a", "23", null]);
  });

  it("lo del listado queda resuelto; lo de una foto, por revisar; lo escrito a mano no se pisa", () => {
    const pieces = [equipment("a", "K23"), equipment("b", "K23")];
    const { names } = matchList(pieces, [], listOf({ K23: "Mesón" }));
    const mine = naming(NO_CHANGES, "a", "Mesa de apoyo");
    const sure = withProposedNames(mine, names, false);
    expect(sure.names).toEqual([
      { id: "a", name: "Mesa de apoyo" },
      { id: "b", name: "Mesón" },
    ]);
    expect(toReview(pieces, sure)).toEqual([]);
    expect(toReview(pieces, withProposedNames(mine, names, true)).map(({ id }) => id)).toEqual([
      "b",
    ]);
  });

  it("para un código suelto ofrece primero lo que dice el listado", () => {
    expect(suggestedNames(["K200"], [], NO_CHANGES, listOf({ K200: "Campana mural" }))[0]).toBe(
      "Campana mural",
    );
  });

  it("cuenta el resultado en palabras simples", () => {
    const list = listOf({ K99: "Horno" }, { unclear: ["K7"] });
    const listed = matchList([equipment("a", "M5")], [], list);
    const html = renderToStaticMarkup(createElement(ListReport, { list, listed }));
    expect(html).toContain("no calzó con ningún equipo");
    for (const code of ["M5", "K99", "K7"]) expect(html).toContain(code);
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
