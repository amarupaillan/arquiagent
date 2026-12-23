/** Short fingerprint of a value. Numbers count to a tenth of a millimetre; key order does not. */
export function shortHash(value: unknown): string {
  const text = stable(value);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995) ^ (b >>> 13);
  }
  return hex(a) + hex(b);
}

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

function stable(value: unknown): string {
  if (typeof value === "number") return String(Math.round(value * 10) / 10 || 0);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([p], [q]) => (p < q ? -1 : 1));
    return `{${entries.map(([k, v]) => `${k}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "";
}

/** Fingerprint of a solid: another material is another solid, even with the same shape. */
export const withMaterial = (hash: string, material: string | undefined): string =>
  material === undefined ? hash : `${hash}-${material}`;
