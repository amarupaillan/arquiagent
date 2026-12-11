import { describe, expect, it } from "vitest";

import { exportIdemKey, parseExportRequest } from "../lib/exports/export-request";

const REVISION = "0aabd8a2-a189-42d9-b9eb-ee76ed37d9c6";

describe("parseExportRequest", () => {
  it("accepts a revision uuid and an available format", () => {
    expect(parseExportRequest({ revisionId: REVISION, format: "dxf" })).toEqual({
      ok: true,
      value: { revisionId: REVISION, format: "dxf" },
    });
  });

  it("rejects DWG and PDF until their decisions are closed", () => {
    for (const format of ["dwg", "pdf"]) {
      const result = parseExportRequest({ revisionId: REVISION, format });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("aún no está disponible");
    }
  });

  it("rejects unknown formats, bad ids and non-object bodies", () => {
    expect(parseExportRequest({ revisionId: REVISION, format: "svg" }).ok).toBe(false);
    expect(parseExportRequest({ revisionId: "no-es-uuid", format: "dxf" }).ok).toBe(false);
    expect(parseExportRequest(null).ok).toBe(false);
    expect(parseExportRequest("dxf").ok).toBe(false);
  });
});

describe("exportIdemKey", () => {
  it("is one key per revision and format, matching the worker's convention", () => {
    expect(exportIdemKey({ revisionId: REVISION, format: "dxf" })).toBe(
      `cad.export:${REVISION}:dxf`,
    );
  });
});
