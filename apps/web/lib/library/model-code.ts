import { plain } from "./kinds.ts";

/** Código de modelo: letras mayúsculas y números juntos, como "XEVC-0711-GPLM" o "TS-49-HC". */
export function modelOf(title: string): string | null {
  const codes = title.match(/(?<![\p{L}\d])[A-Z\d]+(?:[-./][A-Z\d]+)*(?![\p{L}\d])/gu) ?? [];
  const real = codes.filter((code) => /[A-Z]/.test(code) && /\d/.test(code) && code.length > 2);
  return real.sort((a, b) => b.length - a.length)[0]?.slice(0, 60) ?? null;
}

/** Los nombres por los que se conoce un modelo, sin espacios ni signos. */
export function codesOf(model: string): Set<string> {
  // "SkyLine ChillS 101 (727738)": cualquiera de los dos sirve, si el segundo es un código.
  const inside = [...model.matchAll(/\(([^)]*)\)/g)].map(([, code = ""]) => code);
  const codes = inside.filter((code) => /^[A-Z\d-]+$/.test(code) && /\d{3}/.test(code));
  return new Set([model.replace(/\([^)]*\)/g, " "), ...codes].map((name) => joined(plain(name))));
}
const joined = (text: string): string => text.replaceAll(" ", "");
