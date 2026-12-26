import { lookup } from "node:dns";
import { get } from "node:https";
import { BlockList, isIPv4, type LookupFunction } from "node:net";

import { publicUrl } from "./sites.ts";

/** Redes que no son internet: el propio servidor, su red local, la nube donde corre. */
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  PRIVATE.addSubnet(net, bits, "ipv4");
}
/** En IPv6 solo se acepta lo asignado a internet, y dentro de eso no los túneles hacia IPv4. */
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet("2000::", 3, "ipv6");
const TUNNEL6 = new BlockList();
TUNNEL6.addSubnet("2001::", 32, "ipv6");
TUNNEL6.addSubnet("2001:db8::", 32, "ipv6");
TUNNEL6.addSubnet("2002::", 16, "ipv6");

export const isPublicIp = (address: string): boolean =>
  isIPv4(address)
    ? !PRIVATE.check(address, "ipv4")
    : PUBLIC6.check(address, "ipv6") && !TUNNEL6.check(address, "ipv6");

/**
 * Resuelve el nombre y se niega si apunta a una red privada. Es la misma resolución que usa la
 * conexión, así que el nombre no puede cambiar de dirección entre la revisión y la descarga.
 */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const [first] = addresses;
    if (!first || !addresses.every((item) => isPublicIp(item.address))) {
      return callback(new Error("dirección no pública"), "", 0);
    }
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
};

export interface Opened {
  status: number;
  location: string | undefined;
  body: AsyncIterable<Uint8Array> & { destroy(): unknown };
}
export type Open = (url: URL, signal: AbortSignal) => Promise<Opened>;

/** Poly Haven pide que cada programa diga quién es. Un nombre genérico: no se manda nada nuestro. */
export const USER_AGENT = "interior-design-library/1.0";

/** `extra`: cabeceras según la dirección. Se piden en cada salto, así una sesión no sigue a otro sitio. */
export const openHttps =
  (extra: (url: URL) => Record<string, string> = () => ({})): Open =>
  (url, signal) =>
    new Promise((resolve, reject) => {
      const headers = {
        ...extra(url),
        accept: "*/*",
        "accept-encoding": "identity",
        "user-agent": USER_AGENT,
      };
      get(url, { lookup: publicLookup, headers, signal }, (response) => {
        response.on("error", () => undefined);
        resolve({
          status: response.statusCode ?? 0,
          location: response.headers.location,
          body: response,
        });
      }).on("error", reject);
    });

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 45_000;

/**
 * Baja un archivo de internet. `allowed` se revisa en cada salto, no solo al partir. null: no se
 * pudo, no está permitido o pesa más que `max`.
 */
export async function fetchFile(
  raw: string,
  {
    max,
    allowed = () => true,
    open = openHttps(),
  }: {
    max: number;
    allowed?: (url: URL) => boolean;
    open?: Open;
  },
): Promise<Uint8Array | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = publicUrl(raw);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (url === null || !allowed(url)) return null;
      const { status, location, body } = await open(url, signal);
      if (status >= 300 && status < 400 && location !== undefined) {
        body.destroy();
        url = publicUrl(location, url.href);
        continue;
      }
      if (status !== 200) {
        body.destroy();
        return null;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of body) {
        size += chunk.byteLength;
        // Salir del ciclo cierra la conexión.
        if (size > max) return null;
        chunks.push(chunk);
      }
      const file = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        file.set(chunk, at);
        at += chunk.byteLength;
      }
      return file;
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "desconocido";
    console.error(JSON.stringify({ event: "library_download_failed", name }));
  }
  return null;
}

const ascii = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));

/** Qué es un archivo por lo que trae dentro, no por cómo se llama. null: nada que guardemos. */
export function formatOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (ascii(bytes, 0, 4) === "\x89PNG") return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 0, 4) === "glTF") return "glb";
  if (/^AC10\d\d$/.test(ascii(bytes, 0, 6))) return "dwg";
  if (ascii(bytes, 0, 18) === "AutoCAD Binary DXF") return "dxf";
  if (ascii(bytes, 0, 4) === "PK\x03\x04") return "zip";
  // Revit guarda sus familias en un contenedor de Microsoft.
  if (ascii(bytes, 0, 4) === "\xd0\xcf\x11\xe0") return "rfa";
  if (ascii(bytes, 0, 12) === "ISO-10303-21") return "step";
  if (ascii(bytes, 0, 11) === "Kaydara FBX" || /^; FBX \d/.test(ascii(bytes, 0, 7))) return "fbx";
  // SketchUp empieza con su nombre en letras de dos bytes.
  if (ascii(bytes, 0, 4) === "\xff\xfe\xff\x0e" && bytes[4] === 0x53) return "skp";
  if (isStl(bytes)) return "stl";
  if (is3ds(bytes)) return "3ds";
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  // Un DXF de texto abre una sección, a veces después de unos comentarios (999).
  if (/^(?:\u00ef\u00bb\u00bf)?(?:\s*999\r?\n.*\r?\n)*\s*0\s*\r?\n\s*SECTION\s/.test(start))
    return "dxf";
  if (/^[\x20-\x7e]{72}S {0,6}0{0,6}1\s/.test(start)) return "iges";
  if (/^(?:\u00ef\u00bb\u00bf)?\s*</.test(start) && start.includes("<COLLADA")) return "dae";
  if (isGltf(bytes, start)) return "gltf";
  return isObj(bytes) ? "obj" : null;
}

/** El binario no dice qué es, pero su largo sale de cuántos triángulos anuncia. */
function isStl(bytes: Uint8Array): boolean {
  if (bytes.byteLength > 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(80, true) * 50 + 84 === bytes.byteLength) return true;
  }
  return /^\s*solid\b[^\n]*\n\s*facet\s+normal\s/i.test(ascii(bytes, 0, 1024));
}

/** Un 3DS es una caja con otras adentro, y la primera dice cuánto mide el archivo. */
function is3ds(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0x4d || bytes[1] !== 0x4d || bytes.byteLength < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(2, true) === bytes.byteLength;
}

function isGltf(bytes: Uint8Array, start: string): boolean {
  if (!/^(?:\u00ef\u00bb\u00bf)?\s*\{/.test(start)) return false;
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes)) as {
      asset?: { version?: unknown };
      meshes?: unknown;
    };
    return typeof json.asset?.version === "string" && Array.isArray(json.meshes);
  } catch {
    return false;
  }
}

/** Un OBJ es texto sin nada que lo identifique, salvo sus vértices: "v 1.0 2.0 3.0". */
function isObj(bytes: Uint8Array): boolean {
  // Primero suelen venir comentarios, a veces largos.
  const start = new TextDecoder("latin1")
    .decode(bytes.subarray(0, 1024 * 1024))
    .replace(/^\u00ef\u00bb\u00bf/, "");
  if (start.includes("\0") || !/^(?:#|v[nt]?\s|[ogs]\s|mtllib\s|usemtl\s|\s)/.test(start))
    return false;
  return /^[ \t]*v(?:[ \t]+[+-]?\.?\d[\d.eE+-]*){3}/m.test(start);
}

export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
