import { z } from "zod";

import { fetchFile } from "./fetch-file.ts";
import { packGlb } from "./glb.ts";
import type { Kind } from "./kinds.ts";
import type { Candidate } from "./types.ts";

/** Todo lo de Poly Haven es CC0: se puede usar en una entrega. El crédito se muestra igual. */
const LICENSE_URL = "https://polyhaven.com/license";
const API = "https://api.polyhaven.com";
const MB = 1024 * 1024;
const DAY_MS = 86_400_000;
const MAX_FOUND = 8;

export type Download = (url: string, max: number) => Promise<Uint8Array | null>;

/** Baja solo de Poly Haven, también si redirige. */
export const fromPolyHaven: Download = (url, max) =>
  fetchFile(url, {
    max,
    allowed: ({ hostname }) => /(?:^|\.)polyhaven\.(?:com|org)$/.test(hostname),
  });

const Asset = z.object({
  name: z.string(),
  category: z.string().default(""),
  authors: z.record(z.string(), z.unknown()).default({}),
  dimensions: z.tuple([z.number(), z.number(), z.number()]).optional(),
  thumbnail_url: z.string().optional(),
  download_count: z.number().default(0),
});
type Asset = z.infer<typeof Asset>;

const parse = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

let kept: { at: number; assets: Array<[string, Asset]> } | null = null;

async function allAssets(download: Download): Promise<Array<[string, Asset]>> {
  if (download === fromPolyHaven && kept && Date.now() - kept.at < DAY_MS) return kept.assets;
  const bytes = await download(`${API}/assets?type=models`, 8 * MB);
  if (!bytes) throw new Error("Poly Haven no contesta");
  const raw = z.record(z.string(), z.unknown()).parse(parse(bytes));
  const assets = Object.entries(raw).flatMap(([id, value]): Array<[string, Asset]> => {
    const asset = Asset.safeParse(value);
    return asset.success && /^\w+$/.test(id) ? [[id, asset.data]] : [];
  });
  if (download === fromPolyHaven) kept = { at: Date.now(), assets };
  return assets;
}

/** Muebles y lámparas de ese tipo, primero los que más se usan. */
export async function searchPolyHaven(
  kind: Kind,
  download: Download = fromPolyHaven,
): Promise<Candidate[]> {
  const { haven } = kind;
  if (haven === null) return [];
  return (await allAssets(download))
    .filter(([, asset]) => asset.category.includes(haven))
    .sort(([, a], [, b]) => b.download_count - a.download_count)
    .slice(0, MAX_FOUND)
    .map(([id, asset]) => candidateOf(id, asset, kind));
}

function candidateOf(id: string, asset: Asset, kind: Kind): Candidate {
  const [w, d, h] = (asset.dimensions ?? []).map(Math.round);
  return {
    origin: "polyhaven",
    url: `https://polyhaven.com/a/${id}`,
    site: "polyhaven.com",
    title: asset.name,
    brand: null,
    model: null,
    family: kind.family,
    category: kind.category,
    mount: kind.mount,
    state: "read",
    dims: w && d && h ? { w, d, h } : null,
    dimsSource: w && d && h ? `Poly Haven: ${w} x ${d} x ${h} mm` : null,
    dimsUnclear: false,
    photo: asset.thumbnail_url ?? null,
    file: { url: `${API}/files/${id}`, format: "glb" },
    ready: true,
    license: "CC0",
    licenseUrl: LICENSE_URL,
    attribution: `Poly Haven (${Object.keys(asset.authors).join(", ") || "sin autor"})`,
    saved: null,
  };
}

const File = z.object({ url: z.string(), size: z.number().optional() });
const Files = z.object({
  gltf: z.object({
    "1k": z.object({ gltf: File.extend({ include: z.record(z.string(), File) }) }),
  }),
});

/** Arma un GLB con el modelo y sus texturas de 1k: se ve bien y el iPad lo aguanta. */
export async function downloadPolyHaven(
  url: string,
  max: number,
  download: Download = fromPolyHaven,
): Promise<Uint8Array | null> {
  const listing = await download(url, 2 * MB);
  if (!listing) return null;
  const files = Files.safeParse(parse(listing));
  if (!files.success) return null;
  const { gltf } = files.data.gltf["1k"];
  const parts = Object.entries(gltf.include);
  if (parts.length > 60 || parts.reduce((sum, [, part]) => sum + (part.size ?? 0), 0) > max) {
    return null;
  }
  const [main, ...rest] = await Promise.all([
    download(gltf.url, 5 * MB),
    ...parts.map(async ([name, part]) => [name, await download(part.url, max)] as const),
  ]);
  if (!main) return null;
  const contents = new Map<string, Uint8Array>();
  for (const [name, bytes] of rest) {
    if (!bytes) return null;
    contents.set(name, bytes);
  }
  const glb = packGlb(main, contents);
  return glb.byteLength > max ? null : glb;
}
