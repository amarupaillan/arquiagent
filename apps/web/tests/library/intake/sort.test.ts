import { describe, expect, it } from "vitest";

import { knownOf } from "../../../lib/library/intake/known";
import { kindOfFile, type Known, SHEET, sortFiles } from "../../../lib/library/intake/sort";
import { ROWS } from "../../../lib/library/sheets";

const known = knownOf([]);
const keyOf = (brand: string, model: string) =>
  known.find((item) => item.brand === brand && item.model === model)?.key;
const sort = (paths: Array<string | [string, string]>, from: readonly Known[] = known) =>
  sortFiles(
    paths.map((path, i) =>
      typeof path === "string"
        ? { id: `${i}`, path }
        : { id: `${i}`, path: path[0], text: path[1] },
    ),
    from,
  );
const small: Known[] = [
  { key: "a", brand: "True", model: "T-49-HC", name: "Refrigerador T-49-HC" },
  { key: "b", brand: "True", model: "T-49F-HC", name: "Congelador T-49F-HC" },
  { key: "c", brand: "Hobart", model: "R-102", name: "Batidora" },
  { key: "d", brand: "Otra", model: "R-102", name: "Extintor" },
  { key: "e", brand: "Greenheck", model: "CUBE", name: "Extractor" },
];

describe("a qué equipo va cada archivo", () => {
  it("reconoce por su nombre todos los de la lista, con marca y modelo", () => {
    for (const { item } of ROWS) {
      const path = `${item.brand}/${item.model.replaceAll("/", " ")}.step`;
      const [group] = sort([path]);
      const options =
        group?.target && "known" in group.target ? [group.target.known] : group?.options;
      expect(options, path).toContain(keyOf(item.brand, item.model));
    }
  });
  it("los de la lista llevan su marca", () => {
    expect(known).toHaveLength(ROWS.length);
    expect(known.every(({ key }) => key.startsWith(SHEET))).toBe(true);
  });

  it("junta los archivos de un equipo, y no confunde T-49-HC con T-49F-HC", () => {
    const groups = sort(
      ["TRUE_T-49-HC_3D.step", "true/t49-hc/front.jpg", "T-49-HC (1).pdf", "True T-49F-HC.fbx"],
      small,
    );
    expect(groups.map(({ target, files }) => [target, files])).toEqual([
      [{ known: "a" }, ["0", "1", "2"]],
      [{ known: "b" }, ["3"]],
    ]);
  });

  it("la carpeta de más cerca manda", () => {
    const [group] = sort(["True T-49-HC/T-49F-HC/foto.jpg"], small);
    expect(group?.target).toEqual({ known: "b" });
  });

  it.each([
    ["dos marcas con el mismo modelo", "R-102.pdf", "which", ["c", "d"]],
    ["la marca no coincide", "Hobart/T-49-HC.step", "which", ["a"]],
    ["una palabra suelta sin su marca", "cube.step", "sure", ["e"]],
    ["nada que lo diga", "IMG_2041.jpg", "new", []],
  ])("pregunta: %s", (_, path, doubt, options) => {
    expect(sort([path], small)[0]).toMatchObject({ target: null, doubt, options });
  });
  it("la marca decide entre dos con el mismo modelo", () => {
    expect(sort(["Hobart R-102.pdf"], small)[0]?.target).toEqual({ known: "c" });
  });

  it("lee el PDF cuando el nombre no dice nada", () => {
    const title = "True Manufacturing\nModel: T-49-HC\nSwing door refrigerator";
    expect(sort([["ficha.pdf", title]], small)[0]?.target).toEqual({ known: "a" });
    const several = "True refrigeration T-49-HC and T-49F-HC";
    expect(sort([["ficha.pdf", several]], small)[0]).toMatchObject({
      target: null,
      doubt: "brochure",
      options: ["a", "b"],
    });
    // Nombrado muy abajo puede ser un repuesto que le sirve.
    const later = `${"palabra ".repeat(300)} compatible con True T-49-HC`;
    expect(sort([["repuesto.pdf", later]], small)[0]).toMatchObject({ doubt: "sure" });
  });

  it("uno que no está: con marca y modelo es nuevo; sin marca se pregunta con lo que entendió", () => {
    expect(sort(["Hobart/ficha tecnica HL-600.pdf"], small)[0]).toMatchObject({
      target: { fresh: { brand: "Hobart", model: "HL-600", name: "" } },
      doubt: null,
    });
    const groups = sort(["XK-900.step", "XK-900 front.jpg"], small);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ doubt: "new", guess: { brand: "", model: "XK-900" } });
  });

  it("lo reconocido en la misma tanda ayuda con lo que venía al lado", () => {
    const groups = sort(
      [
        "Hobart/a/HL-600.obj",
        ["Hobart/a/ficha.pdf", "Hobart HL-600 mixer"],
        "Hobart/a/IMG_1.jpg",
        "Hobart/a/IMG_2.jpg",
      ],
      small,
    );
    expect(groups).toHaveLength(2);
    // Las fotos sin nombre se preguntan juntas, con el equipo de su carpeta como respuesta probable.
    expect(groups[0]).toMatchObject({ doubt: "sure", options: ["new:hobart hl 600"] });
    expect(groups[0]?.files).toEqual(["2", "3"]);
    expect(groups[1]).toMatchObject({
      target: { fresh: { brand: "Hobart", model: "HL-600" } },
      files: ["0", "1"],
    });
  });

  it("dos fotos sueltas no son del mismo equipo", () => {
    expect(sort(["IMG_1.jpg", "IMG_2.jpg"], small)).toHaveLength(2);
  });
});

it("qué es cada archivo por su nombre", () => {
  expect(["a.STP", "a.dxf", "b.jpeg", "c.pdf"].map(kindOfFile)).toEqual([
    "model",
    "model",
    "photo",
    "sheet",
  ]);
  for (const path of ["a.svg", "a-2D.dwg", "a 2d.dxf", "a.rar", "a.exe", "a.rvt", "sin nombre"]) {
    expect(kindOfFile(path)).toHaveProperty("why");
  }
});
