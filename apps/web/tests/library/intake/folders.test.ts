import { describe, expect, it } from "vitest";

import { foldersToAsk, shelfOf } from "../../../lib/library/intake/folders";
import { type Known, sortFiles } from "../../../lib/library/intake/sort";

const known: Known[] = [
  { key: "a", brand: "Electrolux Professional", model: "700XP 4 zonas (371021)", name: "Cocina" },
];
const brands = ["Electrolux Professional"];
const shelf = (path: string, told = {}) => shelfOf(path, brands, told);

describe("una carpeta ordenada como marca / tipo / código", () => {
  it("dice la marca, qué es y el modelo entero", () => {
    const cases = [
      [
        "Moduline/Carros mantenedores/HHT282E CHT282E 3d.dwg",
        "Moduline",
        "Carro mantenedor",
        "HHT282E CHT282E",
      ],
      [
        "Moduline/Horno regenerador/RRO 082-102 C-D-E 3d.dwg",
        "Moduline",
        "Horno regenerador",
        "RRO 082-102 C-D-E",
      ],
      ["Sammic/Procesador de vegetales/CA-31.dwg", "Sammic", "Procesador de vegetales", "CA-31"],
      ["Electrolux/Abatidor/727730.dwg", "Electrolux Professional", "Abatidor", "727730"],
      [
        "Electrolux/Abatidor/727736_EBFA11E.dwg",
        "Electrolux Professional",
        "Abatidor",
        "EBFA11E (727736)",
      ],
      [
        "Equipos Electrolux Professional/Abatidor/727730.dwg",
        "Electrolux Professional",
        "Abatidor",
        "727730",
      ],
      ["Mis bloques/Sammic/Triturador/DWG/XM-12.dwg", "Sammic", "Triturador", "XM-12"],
      [
        "Electrolux/Lavavajillas/Capota/505092_NHT7.dwg",
        "Electrolux Professional",
        "Lavavajillas capota",
        "NHT7 (505092)",
      ],
      [
        "Electrolux/Lavandería/mesa de planchar/FIT1.dwg",
        "Electrolux Professional",
        "Mesa de planchar",
        "FIT1",
      ],
    ] as const;
    for (const [path, brand, name, model] of cases) {
      expect(shelf(path), path).toMatchObject({ brand, name, model });
    }
  });

  it("no adivina: ni una carpeta suelta, ni un nombre que no trae el modelo", () => {
    for (const path of [
      "XM-12.dwg",
      "Triturador/XM-12.dwg",
      "Hobart/a/HL-600.obj",
      "Sammic/T-49-HC/front.jpg",
      "Sammic/Triturador/front.jpg",
      "Sammic/Triturador/autocad-3d-dwg-triturador-xm-33-230.dwg",
      "Fotos/Triturador/XM-12.dwg",
    ]) {
      expect(shelf(path), path).toBeNull();
    }
  });

  it("si no conoce la marca, pregunta una vez por carpeta", () => {
    const paths = [
      "Bloques/Roaster/Horno a carbón/R56.dwg",
      "Bloques/Roaster/Horno a carbón/R76.dwg",
    ];
    expect(foldersToAsk(paths, brands)).toEqual([
      { folder: "Bloques/Roaster", files: 2, guess: "Roaster" },
    ]);
    expect(foldersToAsk(["Lavandería/Lavadoras/W5180H.dwg"], brands)).toEqual([
      { folder: "Lavandería", files: 1, guess: "" },
    ]);
    const files = paths.map((path, i) => ({ id: `${i}`, path }));
    expect(sortFiles(files, known).every(({ doubt }) => doubt === "new")).toBe(true);
    const groups = sortFiles(files, known, { "Bloques/Roaster": "Roaster" });
    expect(groups.map(({ target }) => target)).toEqual([
      { fresh: { brand: "Roaster", model: "R56", name: "Horno a carbón" } },
      { fresh: { brand: "Roaster", model: "R76", name: "Horno a carbón" } },
    ]);
  });

  it("el que ya está en la librería se reconoce por su número de catálogo", () => {
    const [group] = sortFiles(
      [{ id: "0", path: "Electrolux/Cocina inducción/371021_E7INEH4000.dwg" }],
      known,
    );
    expect(group).toMatchObject({ target: { known: "a" }, doubt: null });
  });
});
