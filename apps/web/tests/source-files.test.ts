import { describe, expect, it } from "vitest";

import {
  SOURCE_ALLOWED_MIME_TYPES,
  SOURCE_MAX_BYTES,
  validateDeclaredSource,
  verifySourceContent,
} from "../lib/projects/source-files";

const MB = 1024 * 1024;
const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

const PNG_HEAD = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00);
const JPEG_HEAD = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10);
const WEBP_HEAD = ascii("RIFF\x24\x00\x00\x00WEBPVP8 ");
const PDF_HEAD = ascii("%PDF-1.7\n%\xe2\xe3");
const DWG_HEAD = ascii("AC1032\x00\x00\x00\x00");
const DXF_HEAD = ascii("  0\r\nSECTION\r\n  2\r\nHEADER\r\n");

describe("SOURCE_MAX_BYTES", () => {
  it("es 50 MB (D35)", () => {
    expect(SOURCE_MAX_BYTES).toBe(50 * MB);
  });
});

describe("SOURCE_ALLOWED_MIME_TYPES", () => {
  // Misma lista que el bucket `sources` (supabase/migrations/20261211120000_*.sql y su prueba).
  it("son los tipos de PDF, PNG, JPEG, WEBP, DXF y DWG, sin application/octet-stream (D35)", () => {
    expect([...SOURCE_ALLOWED_MIME_TYPES].sort()).toEqual([
      "application/acad",
      "application/dxf",
      "application/pdf",
      "application/x-acad",
      "application/x-dwg",
      "application/x-dxf",
      "image/jpeg",
      "image/png",
      "image/vnd.dwg",
      "image/vnd.dxf",
      "image/webp",
    ]);
  });
});

describe("validateDeclaredSource (antes de subir)", () => {
  it.each([
    ["plano.png", "image/png", "png"],
    ["plano.jpg", "image/jpeg", "jpg"],
    ["plano.jpeg", "image/jpeg", "jpg"],
    ["plano.webp", "image/webp", "webp"],
    ["plano.pdf", "application/pdf", "pdf"],
    ["plano.dxf", "application/dxf", "dxf"],
    ["plano.dxf", "image/vnd.dxf", "dxf"],
    ["plano.dwg", "application/acad", "dwg"],
    ["plano.dwg", "image/vnd.dwg", "dwg"],
  ])("acepta %s con tipo %s", (name, mime, kind) => {
    expect(validateDeclaredSource({ name, mime, size: 1000 })).toEqual({ ok: true, kind });
  });

  it.each([
    ["plano.dxf", "application/octet-stream"],
    ["plano.dwg", "application/octet-stream"],
    ["plano.dwg", ""],
  ])("acepta %s llegado como %j (la firma decide después)", (name, mime) => {
    expect(validateDeclaredSource({ name, mime, size: 1000 }).ok).toBe(true);
  });

  it("rechaza una extensión fuera de la lista", () => {
    expect(validateDeclaredSource({ name: "x.exe", mime: "image/png", size: 10 }).ok).toBe(false);
  });

  it("rechaza un tipo declarado que no corresponde a la extensión", () => {
    expect(
      validateDeclaredSource({ name: "plano.png", mime: "application/pdf", size: 10 }).ok,
    ).toBe(false);
  });

  it("rechaza application/octet-stream para extensiones que no son CAD", () => {
    expect(
      validateDeclaredSource({ name: "plano.pdf", mime: "application/octet-stream", size: 10 }).ok,
    ).toBe(false);
  });

  it("rechaza archivos vacíos", () => {
    expect(validateDeclaredSource({ name: "plano.pdf", mime: "application/pdf", size: 0 }).ok).toBe(
      false,
    );
  });

  it("acepta exactamente 50 MB y rechaza un byte más", () => {
    expect(
      validateDeclaredSource({ name: "a.pdf", mime: "application/pdf", size: 50 * MB }).ok,
    ).toBe(true);
    const over = validateDeclaredSource({
      name: "a.pdf",
      mime: "application/pdf",
      size: 50 * MB + 1,
    });
    expect(over).toEqual({ ok: false, error: "El archivo supera 50 MB." });
  });

  it("restringe a fondos cuando se pide solo fondo (PNG, JPG, WEBP, PDF)", () => {
    expect(
      validateDeclaredSource({
        name: "a.dxf",
        mime: "application/dxf",
        size: 10,
        purpose: "background",
      }).ok,
    ).toBe(false);
  });
});

describe("verifySourceContent (firma del archivo ya subido)", () => {
  it.each([
    ["png", PNG_HEAD],
    ["jpg", JPEG_HEAD],
    ["webp", WEBP_HEAD],
    ["pdf", PDF_HEAD],
    ["dwg", DWG_HEAD],
    ["dxf", DXF_HEAD],
  ] as const)("reconoce la firma de %s", (kind, head) => {
    expect(verifySourceContent(kind, head)).toBe(true);
  });

  it("un DXF con la extensión y sin firma DXF se rechaza", () => {
    expect(verifySourceContent("dxf", PDF_HEAD)).toBe(false);
  });

  it("un DWG disfrazado de DXF (firma AC10) no pasa como DXF", () => {
    expect(verifySourceContent("dxf", DWG_HEAD)).toBe(false);
  });

  it("un PDF renombrado a PNG se rechaza", () => {
    expect(verifySourceContent("png", PDF_HEAD)).toBe(false);
  });

  it("un DWG sin versión AC10xx se rechaza", () => {
    expect(verifySourceContent("dwg", ascii("AC99xx"))).toBe(false);
  });

  it("un DXF con BOM UTF-8 se reconoce", () => {
    expect(verifySourceContent("dxf", ascii("﻿  0\r\nSECTION\r\n"))).toBe(true);
  });

  it("contenido vacío no tiene firma", () => {
    expect(verifySourceContent("pdf", new Uint8Array())).toBe(false);
  });
});
