import { describe, expect, it, vi } from "vitest";

import { fileKind, isCad } from "../lib/imports/file-kind";
import { listKind } from "../lib/imports/code-list";
import { LIST_MAX_BYTES } from "../lib/imports/formats";
import { DOCUMENT_KINDS, DOCUMENT_MAX_BYTES, type DocumentKind } from "../lib/folders/types";
import { LIBRARY_FORMATS } from "../lib/library/formats";
import { documentGuide, documentRefusal, sizeText } from "../lib/uploads/documents";
import { EQUIPMENT_GUIDE } from "../lib/uploads/equipment";
import { CODES_GUIDE, PLAN_GUIDE, type UploadGuide } from "../lib/uploads/guides";

vi.mock("server-only", () => ({}));

const said = (guide: UploadGuide, fates: readonly string[]): string =>
  guide.formats
    .filter(({ fate }) => fates.includes(fate))
    .map(({ name }) => name)
    .join(" ");
const READ = ["best", "ok", "partly"];

describe("lo que la app promete al subir es lo que acepta", () => {
  it.each([
    ["un plano", PLAN_GUIDE],
    ["un listado", CODES_GUIDE],
    ["un equipo", EQUIPMENT_GUIDE],
  ])("%s: dice cuál conviene, qué pasa con cada uno, el tope y un ejemplo", (_, guide) => {
    expect(guide.formats[0]?.fate).toBe("best");
    for (const { how } of guide.formats) expect(how).toMatch(/\.$/);
    expect(guide.max).toMatch(/\d+ MB/);
    expect(guide.example.length).toBeGreaterThan(20);
  });

  it("equipos: están todos los de la tabla, y los que no se reciben quedan aparte", () => {
    expect(said(EQUIPMENT_GUIDE, ["best"])).toBe("3D en STEP Ficha en PDF");
    for (const { name, state } of LIBRARY_FORMATS) {
      expect(said(EQUIPMENT_GUIDE, state === "no" ? ["no"] : [...READ, "kept"])).toContain(name);
    }
  });

  it("documentos de un proyecto: nombra todos los que acepta cada clase, y ninguno más", () => {
    for (const kind of Object.keys(DOCUMENT_KINDS) as DocumentKind[]) {
      const guide = documentGuide(kind);
      const names = said(guide, READ).match(/[A-Z]+/g) ?? [];
      const accepted = DOCUMENT_KINDS[kind].extensions.filter((item) => item !== "jpeg");
      expect(names).toEqual(accepted.map((item) => item.toUpperCase()));
      expect(guide.formats[0]?.fate).toBe("best");
      expect(guide.max).toContain("50 MB");
    }
  });

  it("documentos: lo que no vale la pena mandar se dice antes, con qué hacer", () => {
    expect(documentRefusal("section", { name: "a.pdf", size: 0 })).toContain("vacío");
    const heavy = { name: "a.pdf", size: DOCUMENT_MAX_BYTES + 1 };
    expect(documentRefusal("section", heavy)).toContain("50 MB");
    expect(documentRefusal("photo", { name: "IMG_1.HEIC", size: 9 })).toContain("JPG");
    expect(documentRefusal("section", { name: "a.pdf", size: DOCUMENT_MAX_BYTES })).toBeNull();
    expect([sizeText(20), sizeText(1.5 * 1024 * 1024)]).toEqual(["1 KB", "1,5 MB"]);
  });

  it("planos: los de CAD que se leen están en la guía", () => {
    const names = said(PLAN_GUIDE, READ);
    const heads = {
      PDF: "%PDF-1.7",
      DXF: "0\nSECTION\n",
      DWG: "AC1032",
      SVG: "<svg xmlns=''>",
    };
    for (const [name, head] of Object.entries(heads)) {
      expect(isCad(fileKind(new TextEncoder().encode(head)))).toBe(true);
      expect(names).toContain(name);
    }
    expect(names).toContain("DWFx");
  });

  it("listados: acepta lo que dice, y lo que no, lo explica", async () => {
    const file = (name: string, data: BlobPart) => new File([data], name);
    expect(await listKind(file("a.pdf", "%PDF-1.7"))).toBe("pdf");
    expect(await listKind(file("a.xlsx", "PK\x03\x04"))).toBe("xlsx");
    expect(await listKind(file("a.csv", "K23;Horno"))).toBe("csv");
    await expect(listKind(file("a.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])))).rejects.toThrow(
      ".xlsx",
    );
    await expect(listKind(file("a.docx", "PK\x03\x04"))).rejects.toThrow("Guárdelo como Excel");
    const heavy = file("a.pdf", new Uint8Array(LIST_MAX_BYTES + 1));
    await expect(listKind(heavy)).rejects.toThrow("20 MB");
  });
});
