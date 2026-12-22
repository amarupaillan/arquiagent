import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { z } from "zod";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { fetchFile, formatOf, IMAGE_TYPES } from "./fetch-file";
import { type FinderDeps, type Found, findProducts, queryOf, readCandidate } from "./finder";
import type { Web } from "./firecrawl";
import { readyBounds } from "./glb";
import type { Identify } from "./identify";
import { GENERIC, kindOf, matches, plain } from "./kinds";
import { downloadPolyHaven } from "./polyhaven";
import { publicUrl, siteOf } from "./sites";
import {
  type Candidate,
  type Dims,
  FAMILIES,
  type Family,
  type Mount,
  type Product,
} from "./types";

const MB = 1024 * 1024;
export const PHOTO_MAX = 10 * MB;
export const MODEL_MAX = 50 * MB;
const BUCKET = "assets";
/**
 * La librería completa se filtra en memoria, así las tildes y los plurales no dependen de la base.
 * Con más productos que esto, los más antiguos no aparecen: ahí toca buscar en la base.
 */
const MAX_PRODUCTS = 1000;
/** Ids por consulta: van en la dirección, que tiene un largo máximo. */
const CHUNK = 100;

const unavailable = (): PlanError =>
  new PlanError(503, "UNAVAILABLE", "No pude abrir la librería. Vuelva a intentarlo.");
const notFound = (): PlanError => new PlanError(404, "NOT_FOUND", "Ese producto no está.");

// ── Productos ──────────────────────────────────────────────────

const ITEM =
  "id, category, name, brand, model, family, mount, dims_mm, model_asset_id, photo_asset_id, source_url, status";
const FILE = "id, license, license_url, attribution, storage_path, meta";

const Side = z.number().int().min(1).max(15_000);
export const DimsInput = z.strictObject({ w: Side, d: Side, h: Side });
const Triple = z.tuple([z.number(), z.number(), z.number()]);
const Meta = z.object({
  format: z.string(),
  bounds: z.object({ min: Triple, max: Triple }).nullable().catch(null).default(null),
});

type Db1<T extends "catalog_item" | "asset" | "library_search"> =
  import("../database.types").Database["public"]["Tables"][T]["Row"];
type Item = Pick<
  Db1<"catalog_item">,
  | "id"
  | "category"
  | "name"
  | "brand"
  | "model"
  | "family"
  | "mount"
  | "dims_mm"
  | "model_asset_id"
  | "photo_asset_id"
  | "source_url"
  | "status"
>;
type File = Pick<
  Db1<"asset">,
  "id" | "license" | "license_url" | "attribution" | "storage_path" | "meta"
>;

function toProduct(item: Item, files: ReadonlyMap<string, File>): Product {
  const dims = DimsInput.safeParse(item.dims_mm);
  const model = files.get(item.model_asset_id ?? "");
  const photo = files.get(item.photo_asset_id ?? "");
  const meta = model ? Meta.safeParse(model.meta) : null;
  const url = item.source_url === null ? null : publicUrl(item.source_url);
  const credit = model ?? photo;
  const at = `/api/libreria/${item.id}/archivo`;
  return {
    id: item.id,
    name: item.name ?? ([item.brand, item.model].filter(Boolean).join(" ") || item.category),
    brand: item.brand,
    model: item.model,
    family: FAMILIES.find((family) => family === item.family) ?? "equipment",
    category: item.category,
    dims: dims.success ? dims.data : null,
    mount: item.mount as Mount | null,
    photo: photo ? `${at}/foto` : null,
    model3d: meta?.success
      ? {
          url: `${at}/modelo`,
          format: meta.data.format,
          ready: meta.data.bounds !== null,
          bounds: meta.data.bounds,
        }
      : null,
    source: url ? { site: siteOf(url), url: url.href } : null,
    license: credit?.license ?? null,
    licenseUrl: credit?.license_url ?? null,
    attribution: credit?.attribution ?? null,
    confirmed: item.status === "confirmed",
    generic: false,
  };
}

async function filesOf(db: Db, member: Member, items: readonly Item[]): Promise<Map<string, File>> {
  const ids = items
    .flatMap((item) => [item.model_asset_id, item.photo_asset_id])
    .filter((id) => id !== null);
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK),
  );
  const answers = await Promise.all(
    chunks.map((chunk) => db.from("asset").select(FILE).eq("org_id", member.orgId).in("id", chunk)),
  );
  return new Map(
    answers.flatMap(({ data, error }) => {
      if (error) throw unavailable();
      return data.map((file) => [file.id, file] as const);
    }),
  );
}

export interface LibraryFilter {
  text?: string;
  family?: Family | undefined;
  /** Solo lo que está en un plano: la maqueta pide así sus archivos 3D. */
  ids?: readonly string[] | undefined;
}

/** Lo guardado, primero lo más nuevo, y después las piezas genéricas (L-1). */
export async function listProducts(
  db: Db,
  member: Member,
  { text = "", family, ids }: LibraryFilter = {},
): Promise<Product[]> {
  let query = db.from("catalog_item").select(ITEM).eq("org_id", member.orgId);
  if (ids) query = query.in("id", [...ids]);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(MAX_PRODUCTS);
  if (error) throw unavailable();
  const wanted = (product: Product): boolean =>
    (family === undefined || product.family === family) && matches(product, text);
  // Se filtra antes de pedir los archivos: así se consultan solo los que se van a mostrar.
  const items = data.filter((item) => wanted(toProduct(item, new Map())));
  const files = await filesOf(db, member, items);
  return [...items.map((item) => toProduct(item, files)), ...(ids ? [] : GENERIC.filter(wanted))];
}

/** Un producto guardado o una pieza genérica. */
export async function getProduct(db: Db, member: Member, id: string): Promise<Product> {
  const generic = GENERIC.find((item) => item.id === id);
  if (generic) return generic;
  if (!z.uuid().safeParse(id).success) throw notFound();
  const [product] = await listProducts(db, member, { ids: [id] });
  if (!product) throw notFound();
  return product;
}

export interface ProductChange {
  name?: string | undefined;
  dims?: z.infer<typeof DimsInput> | undefined;
  /** La persona revisó los datos. Desde aquí ya no se cambian. */
  confirmed?: true | undefined;
}

export async function changeProduct(
  db: Db,
  member: Member,
  id: string,
  { name, dims, confirmed }: ProductChange,
): Promise<Product> {
  const { data, error } = await db
    .from("catalog_item")
    .update({
      ...(name === undefined ? {} : { name }),
      // La frase de la página ya no respalda una medida puesta a mano.
      ...(dims === undefined ? {} : { dims_mm: dims, dims_source: null }),
      ...(confirmed ? { status: "confirmed", confirmed_by: member.userId } : {}),
    })
    .eq("id", id)
    .eq("org_id", member.orgId)
    .eq("status", "draft")
    .select("id");
  if (error) throw unavailable();
  if (data.length === 0) {
    await getProduct(db, member, id);
    throw new PlanError(409, "CONFIRMED", "Ese producto ya está confirmado y no se cambia.");
  }
  return getProduct(db, member, id);
}

/** Lo ya puesto en un plano conserva su nombre y sus medidas. */
export async function removeProduct(db: Db, member: Member, id: string): Promise<void> {
  const { data, error } = await db
    .from("catalog_item")
    .delete()
    .eq("id", id)
    .eq("org_id", member.orgId)
    .eq("status", "draft")
    .select("id");
  if (error) throw unavailable();
  if (data.length > 0) return;
  await getProduct(db, member, id);
  throw new PlanError(409, "CONFIRMED", "Ese producto ya está confirmado y no se puede quitar.");
}

/** Contenido de la foto o del archivo 3D de un producto. */
export async function openFile(
  db: Db,
  member: Member,
  id: string,
  which: "foto" | "modelo",
): Promise<{ blob: Blob; format: string }> {
  const { data: item } = await db
    .from("catalog_item")
    .select(ITEM)
    .eq("id", id)
    .eq("org_id", member.orgId)
    .maybeSingle();
  if (!item) throw notFound();
  const files = await filesOf(db, member, [item]);
  const file = files.get((which === "foto" ? item.photo_asset_id : item.model_asset_id) ?? "");
  const meta = file ? Meta.safeParse(file.meta) : null;
  if (!file || !meta?.success) throw notFound();
  const { data: blob, error } = await db.storage.from(BUCKET).download(file.storage_path);
  if (error || !blob) throw unavailable();
  return { blob, format: meta.data.format };
}

// ── Buscador ───────────────────────────────────────────────────

/** Lo que el buscador usa de afuera. */
export interface Outside {
  web: Web | null;
  haven: FinderDeps["haven"];
  identify: Identify | null;
  /** Baja un archivo de internet. Se cambia en las pruebas. */
  download?: typeof fetchFile;
  downloadHaven?: typeof downloadPolyHaven;
}

export interface SearchResult extends Found {
  id: string;
  /** Lo que se buscó, también cuando salió de una foto. */
  query: string;
}

const NullText = z.string().nullable();
const StoredCandidate: z.ZodType<Candidate> = z.object({
  origin: z.enum(["web", "polyhaven"]),
  url: z.string(),
  site: z.string(),
  title: z.string(),
  brand: NullText,
  model: NullText,
  family: z.enum(FAMILIES),
  category: z.string(),
  mount: z.enum(["floor", "counter", "wall", "ceiling"]).nullable(),
  state: z.enum(["read", "blocked", "failed"]),
  dims: DimsInput.nullable(),
  dimsSource: NullText,
  dimsUnclear: z.boolean(),
  photo: NullText,
  file: z.object({ url: z.string(), format: z.string() }).nullable(),
  ready: z.boolean(),
  license: z.string(),
  licenseUrl: NullText,
  attribution: NullText,
  saved: NullText,
});

async function allowedSites(db: Db, member: Member): Promise<Set<string>> {
  const { data, error } = await db
    .from("source_allowlist")
    .select("domain, purpose")
    .eq("org_id", member.orgId);
  if (error) throw unavailable();
  return new Set(data.filter((row) => row.purpose !== "assets").map((row) => row.domain));
}

export async function searchProducts(
  db: Db,
  member: Member,
  input: { text: string; photo: Uint8Array | null },
  outside: Outside,
): Promise<SearchResult> {
  let query = input.text;
  if (input.photo) {
    if (!outside.identify) {
      throw new PlanError(503, "NO_AI", "Todavía no puedo mirar fotos. Escriba qué es.");
    }
    query = queryOf(await outside.identify(input.photo, input.text));
  }
  const found = await findProducts(query, { ...outside, allowed: await allowedSites(db, member) });
  const candidates = await markSaved(db, member, found.candidates);
  const { data, error } = await db
    .from("library_search")
    .insert({ org_id: member.orgId, query, candidates: candidates as unknown as Json })
    .select("id")
    .single();
  if (error || !data) throw unavailable();
  return { id: data.id, query, ...found, candidates };
}

const keyOf = (candidate: Candidate): string => `${candidate.origin}:${candidate.url}`;

/** Lo que ya está en la librería se muestra como guardado. */
async function markSaved(
  db: Db,
  member: Member,
  candidates: readonly Candidate[],
): Promise<Candidate[]> {
  if (candidates.length === 0) return [];
  // Las direcciones traen comas y paréntesis: de a una, y no en una sola lista.
  const saved = await Promise.all(candidates.map((item) => savedAs(db, member, keyOf(item))));
  return candidates.map((item, i) => ({ ...item, saved: saved[i] ?? null }));
}

async function savedAs(db: Db, member: Member, key: string): Promise<string | null> {
  const { data, error } = await db
    .from("catalog_item")
    .select("id")
    .eq("org_id", member.orgId)
    .eq("source_key", key)
    .maybeSingle();
  if (error) throw unavailable();
  return data?.id ?? null;
}

async function openSearch(
  db: Db,
  member: Member,
  id: string,
  index: number,
): Promise<{ query: string; candidates: Candidate[]; candidate: Candidate }> {
  const { data, error } = await db
    .from("library_search")
    .select("query, candidates")
    .eq("id", id)
    .eq("org_id", member.orgId)
    .maybeSingle();
  if (error) throw unavailable();
  const stored = z.array(StoredCandidate).safeParse(data?.candidates);
  const candidate = stored.success ? stored.data[index] : undefined;
  if (!data || !stored.success || !candidate) {
    throw new PlanError(404, "NOT_FOUND", "Esa búsqueda ya no está. Búsquelo de nuevo.");
  }
  return { query: data.query, candidates: stored.data, candidate };
}

/** Permite el sitio de una opción, porque la persona lo pidió, y lee su página (L-4). */
export async function readOption(
  db: Db,
  member: Member,
  searchId: string,
  index: number,
  { web }: Pick<Outside, "web">,
): Promise<Candidate> {
  const { candidates, candidate } = await openSearch(db, member, searchId, index);
  if (candidate.state === "read") return candidate;
  const url = publicUrl(candidate.url);
  if (candidate.origin !== "web" || !url) throw notFound();
  if (!web) {
    throw new PlanError(503, "NOT_CONNECTED", "Falta conectar el buscador de internet.");
  }
  const site = siteOf(url);
  if (!(await allowedSites(db, member)).has(site)) {
    const { error } = await db
      .from("source_allowlist")
      .insert({ org_id: member.orgId, domain: site, purpose: "catalog" });
    // 23505: otra persona lo permitió recién.
    if (error && error.code !== "23505") throw unavailable();
  }
  const read = await readCandidate(candidate, web);
  const next = candidates.map((item, i) => (i === index ? read : item));
  const { error } = await db
    .from("library_search")
    .update({ candidates: next as unknown as Json })
    .eq("id", searchId)
    .eq("org_id", member.orgId);
  if (error) throw unavailable();
  return read;
}

export interface SaveInput {
  search: string;
  option: number;
  /** Lo que la persona corrigió o completó. */
  name?: string | undefined;
  category?: string | undefined;
  dims?: Dims | undefined;
}

export interface Saved {
  product: Product;
  /** Ya estaba en la librería. */
  repeated: boolean;
  /** Archivos que el sitio ofrecía y no se pudieron bajar. */
  missing: Array<"photo" | "model">;
}

/**
 * Guarda en la librería la opción que la persona eligió. Los archivos van primero y el producto al
 * final: si algo se corta queda un archivo suelto, nunca un producto a medias.
 */
export async function saveOption(
  db: Db,
  member: Member,
  input: SaveInput,
  {
    download = fetchFile,
    downloadHaven = downloadPolyHaven,
  }: Pick<Outside, "download" | "downloadHaven"> = {},
): Promise<Saved> {
  const { candidate } = await openSearch(db, member, input.search, input.option);
  const key = keyOf(candidate);
  const before = await savedAs(db, member, key);
  if (before) return { product: await getProduct(db, member, before), repeated: true, missing: [] };

  const url = publicUrl(candidate.url);
  if (!url) throw notFound();
  const site = siteOf(url);
  const haven = candidate.origin === "polyhaven";
  // La búsqueda es un registro que otra persona pudo escribir: lo que da permiso es la lista.
  if (haven ? site !== "polyhaven.com" : !(await allowedSites(db, member)).has(site)) {
    throw new PlanError(409, "SITE", "Primero permita abrir ese sitio.");
  }

  const { photo, file } = candidate;
  const [photoBytes, modelBytes] = await Promise.all([
    photo ? download(photo, { max: PHOTO_MAX }) : null,
    !file
      ? null
      : haven
        ? downloadHaven(file.url, MODEL_MAX).catch(() => null)
        : download(file.url, { max: MODEL_MAX, allowed: (next) => siteOf(next) === site }),
  ]);
  const [photoId, modelId] = await Promise.all([
    photoBytes && storeFile(db, member, candidate, "photo", photoBytes),
    modelBytes && storeFile(db, member, candidate, "model", modelBytes),
  ]);

  const category = plainCategory(input.category) ?? candidate.category;
  const kind = kindOf(category);
  const { data, error } = await db
    .from("catalog_item")
    .insert({
      org_id: member.orgId,
      name: input.name ?? candidate.title,
      category,
      family: input.category ? (kind?.family ?? candidate.family) : candidate.family,
      mount: input.category ? (kind?.mount ?? candidate.mount) : candidate.mount,
      brand: candidate.brand,
      model: candidate.model,
      dims_mm: (input.dims ?? candidate.dims) as unknown as Json,
      dims_source: input.dims ? null : candidate.dimsSource,
      photo_asset_id: photoId || null,
      model_asset_id: modelId || null,
      source_url: url.href,
      source_key: key,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const other = await savedAs(db, member, key);
    if (other) return { product: await getProduct(db, member, other), repeated: true, missing: [] };
  }
  if (error || !data) throw unavailable();
  return {
    product: await getProduct(db, member, data.id),
    repeated: false,
    missing: [
      ...(photo && !photoId ? (["photo"] as const) : []),
      ...(file && !modelId ? (["model"] as const) : []),
    ],
  };
}

const plainCategory = (text: string | undefined): string | undefined =>
  text === undefined ? undefined : (kindOf(text)?.category ?? (plain(text) || undefined));

/** null: el archivo no es lo que decía ser, o no se pudo guardar. */
async function storeFile(
  db: Db,
  member: Member,
  candidate: Candidate,
  kind: "photo" | "model",
  bytes: Uint8Array,
): Promise<string | null> {
  const format = formatOf(bytes);
  if (format === null || (kind === "photo") !== Object.hasOwn(IMAGE_TYPES, format)) return null;
  const path = `${member.orgId}/library/${randomUUID()}.${format}`;
  const { error: failed } = await db.storage.from(BUCKET).upload(path, bytes, {
    contentType: IMAGE_TYPES[format] ?? "application/octet-stream",
    upsert: false,
  });
  if (failed) return null;
  const meta = { format, ...(format === "glb" ? { bounds: readyBounds(bytes) } : {}) };
  const { data, error } = await db
    .from("asset")
    .insert({
      org_id: member.orgId,
      kind,
      name: candidate.title,
      source_url: candidate.url,
      license: candidate.license,
      license_url: candidate.licenseUrl,
      attribution: candidate.attribution,
      storage_path: path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      meta: meta as unknown as Json,
      provisional: true,
    })
    .select("id")
    .single();
  return error || !data ? null : data.id;
}
