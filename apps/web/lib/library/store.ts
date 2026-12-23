import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { Component, EquipmentBuild } from "@arquiagent/ops-schema";
import { z } from "zod";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { PlanError } from "../plans/errors";
import { oneAtATime } from "../plans/jobs";
import type { Db } from "../plans/store";
import { fetchFile, formatOf, IMAGE_TYPES } from "./fetch-file";
import {
  findAtSuppliers,
  type FinderDeps,
  type Found,
  findProducts,
  isPdf,
  queryOf,
  readCandidate,
} from "./finder";
import { convertFile } from "./convert-file";
import { type Web, WebError } from "./firecrawl";
import { readyBounds } from "./glb";
import type { Identify } from "./identify";
import { GENERIC, kindOf, matches, plain } from "./kinds";
import { lacksColumns } from "./own";
import { isOwn } from "./place";
import { downloadPolyHaven } from "./polyhaven";
import { publicUrl, siteOf } from "./sites";
import { listSuppliers, MAX_SUPPLIERS } from "./supplier-store";
import type { Supplier } from "./suppliers";
import { fixedDims, tagFor } from "./tags";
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
  "id, category, name, brand, model, family, mount, dims_mm, model_asset_id, photo_asset_id, source_url, source_key, status";
/** Las columnas de `20261222170000_library_tags.sql`. Sin esa migración la librería se lista igual. */
const TAGGED = `${ITEM}, tag, component, build`;
const FILE = "id, license, license_url, attribution, storage_path, meta";

const Side = z.number().int().min(1).max(15_000);
export const DimsInput = z.strictObject({ w: Side, d: Side, h: Side });
const Triple = z.tuple([z.number(), z.number(), z.number()]);
const Meta = z.object({
  format: z.string(),
  bounds: z.object({ min: Triple, max: Triple }).nullable().catch(null).default(null),
  /** Lo que publica el fabricante, si se convirtió. */
  original: z.object({ format: z.string(), path: z.string() }).optional().catch(undefined),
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
  | "source_key"
  | "status"
> &
  Partial<Pick<Db1<"catalog_item">, "tag" | "component" | "build">>;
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
  const tag = tagFor(item);
  const own = isOwn({ tag });
  const component = own ? Component.safeParse(item.component) : null;
  const build = own ? EquipmentBuild.safeParse(item.build) : null;
  return {
    id: item.id,
    tag,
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
          original: meta.data.original
            ? { url: `${at}/original`, format: meta.data.original.format }
            : null,
        }
      : null,
    source: url ? { site: siteOf(url), url: url.href } : null,
    license: credit?.license ?? null,
    licenseUrl: credit?.license_url ?? null,
    attribution: credit?.attribution ?? null,
    confirmed: item.status === "confirmed",
    generic: false,
    ...(component?.success ? { component: component.data } : {}),
    ...(build?.success ? { build: build.data } : {}),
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
  const read = (columns: string) => {
    let query = db
      .from("catalog_item")
      .select(columns as typeof ITEM)
      .eq("org_id", member.orgId);
    if (ids) query = query.in("id", [...ids]);
    return query.order("created_at", { ascending: false }).limit(MAX_PRODUCTS);
  };
  let answer = await read(TAGGED);
  if (lacksColumns(answer.error)) answer = await read(ITEM);
  if (answer.error) throw unavailable();
  const data: Item[] = answer.data;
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
  if (name !== undefined || dims !== undefined) {
    const product = await getProduct(db, member, id);
    // También lo cuida la base (`private.guard_catalog_tag`).
    if (product.tag === "certified" && (name !== undefined || product.dims !== null)) {
      throw new PlanError(409, "LOCKED", "Es un producto de marca y no se modifica.");
    }
    if (dims !== undefined && fixedDims(product)) {
      throw new PlanError(
        409,
        "VARIANT",
        "Para cambiarle las medidas, póngalo en un plano y cámbielo ahí. Queda como uno nuevo.",
      );
    }
  }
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
  which: "foto" | "modelo" | "original",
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
  const { original } = meta.data;
  if (which === "original" && !original) throw notFound();
  const { path, format } =
    which === "original" && original
      ? original
      : { path: file.storage_path, format: meta.data.format };
  const { data: blob, error } = await db.storage.from(BUCKET).download(path);
  if (error || !blob) throw unavailable();
  return { blob, format };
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
  /** Pasa a GLB el archivo del fabricante. Se cambia en las pruebas. */
  convert?: typeof convertFile;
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
  state: z.enum(["read", "found", "blocked", "failed"]),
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
  input: {
    text: string;
    photo: Uint8Array | null;
    /** Buscar en los sitios de estos proveedores, o de todos los de la lista. */
    at?: readonly Supplier[] | "suppliers" | undefined;
  },
  outside: Outside,
): Promise<SearchResult> {
  let query = input.text;
  if (input.photo) {
    if (!outside.identify) {
      throw new PlanError(503, "NO_AI", "Todavía no puedo mirar fotos. Escriba qué es.");
    }
    query = queryOf(await outside.identify(input.photo, input.text));
  }
  const suppliers = input.at === "suppliers" ? await listSuppliers(db, member) : input.at;
  if (suppliers?.length === 0) {
    throw new PlanError(409, "NO_SUPPLIERS", "Primero diga en qué empresas busco.");
  }
  const found = suppliers
    ? await findAtSuppliers(query, suppliers.slice(0, MAX_SUPPLIERS), outside.web)
    : await findProducts(query, { ...outside, allowed: await allowedSites(db, member) });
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
): Promise<{ createdBy: string | null; candidates: Candidate[]; candidate: Candidate }> {
  const { data, error } = await db
    .from("library_search")
    .select("created_by, candidates")
    .eq("id", id)
    .eq("org_id", member.orgId)
    .maybeSingle();
  if (error) throw unavailable();
  const stored = z.array(StoredCandidate).safeParse(data?.candidates);
  const candidate = stored.success ? stored.data[index] : undefined;
  if (!data || !stored.success || !candidate) {
    throw new PlanError(404, "NOT_FOUND", "Esa búsqueda ya no está. Búsquelo de nuevo.");
  }
  return { createdBy: data.created_by, candidates: stored.data, candidate };
}

/** Permite el sitio de una opción, porque la persona lo pidió, y lee su página (L-4). */
export async function readOption(
  db: Db,
  member: Member,
  searchId: string,
  index: number,
  { web }: Pick<Outside, "web">,
): Promise<Candidate> {
  const { createdBy, candidate } = await openSearch(db, member, searchId, index);
  if (candidate.state === "read") return candidate;
  // La base solo deja anotar en una búsqueda propia: se avisa antes de gastar.
  if (createdBy !== null && createdBy !== member.userId) {
    throw new PlanError(409, "NOT_YOURS", "Esa búsqueda la hizo otra persona. Búsquelo de nuevo.");
  }
  const url = publicUrl(candidate.url);
  if (candidate.origin !== "web" || !url || isPdf(url)) throw notFound();
  if (!web) {
    throw new PlanError(503, "NOT_CONNECTED", "Falta conectar el buscador de internet.");
  }
  const site = siteOf(url);
  if (!(await allowedSites(db, member)).has(site)) {
    const { error } = await db
      .from("source_allowlist")
      .insert({ org_id: member.orgId, domain: site, purpose: "catalog" });
    if (error && error.code !== "23505") throw unavailable();
    // Ya estaba en la lista: lo permitió otra persona recién, o quedó reservado para otra cosa.
    if (error && !(await allowedSites(db, member)).has(site)) {
      throw new PlanError(409, "SITE", "Ese sitio está permitido solo para otra cosa.");
    }
  }
  const read = await readCandidate(candidate, web).catch((error: unknown) => {
    if (!(error instanceof WebError)) throw error;
    throw new PlanError(429, "LIMIT", "Se usó el tope de búsquedas de hoy. Siga mañana.");
  });
  // Pueden leerse dos opciones a la vez: cada una anota la suya sobre lo que dejó la otra.
  return oneAtATime(`busqueda:${searchId}`, async () => {
    const { candidates } = await openSearch(db, member, searchId, index);
    const next = candidates.map((item, i) => (i === index ? read : item));
    const { data, error } = await db
      .from("library_search")
      .update({ candidates: next as unknown as Json })
      .eq("id", searchId)
      .eq("org_id", member.orgId)
      .select("id");
    if (error || data.length === 0) throw unavailable();
    return read;
  });
}

/** Foto de una opción. Pasa por aquí para que el otro sitio no sepa quién la mira. */
export async function optionPhoto(
  db: Db,
  member: Member,
  searchId: string,
  index: number,
  { download = fetchFile }: Pick<Outside, "download"> = {},
): Promise<{ bytes: Uint8Array; format: string }> {
  const { candidate } = await openSearch(db, member, searchId, index);
  const bytes = candidate.photo ? await download(candidate.photo, { max: PHOTO_MAX }) : null;
  const format = bytes ? formatOf(bytes) : null;
  if (!bytes || format === null || !Object.hasOwn(IMAGE_TYPES, format)) throw notFound();
  return { bytes, format };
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

type Downloads = Pick<Outside, "download" | "downloadHaven" | "convert">;

/**
 * Guarda en la librería la opción que la persona eligió. Los archivos van primero y el producto al
 * final: si algo se corta queda un archivo suelto, nunca un producto a medias. Guardar de nuevo no lo
 * repite, pero sí vuelve a buscar el archivo que faltó.
 *
 * Va de a uno: cada archivo pesa hasta 50 MB y varios a la vez dejan al servidor sin memoria.
 */
export function saveOption(
  db: Db,
  member: Member,
  input: SaveInput,
  downloads: Downloads = {},
): Promise<Saved> {
  return oneAtATime("libreria:guardar", () => save(db, member, input, downloads));
}

async function save(
  db: Db,
  member: Member,
  input: SaveInput,
  downloads: Downloads,
): Promise<Saved> {
  const { candidate } = await openSearch(db, member, input.search, input.option);
  const url = publicUrl(candidate.url);
  if (!url) throw notFound();
  const site = siteOf(url);
  // La búsqueda es un registro que otra persona pudo escribir: lo que da permiso es la lista.
  const open =
    candidate.origin === "polyhaven"
      ? site === "polyhaven.com"
      : (candidate.state === "read" || candidate.state === "failed") &&
        (await allowedSites(db, member)).has(site);
  const key = keyOf(candidate);
  const before = await savedAs(db, member, key);
  if (before) return complete(db, member, before, open ? candidate : null, site, downloads);
  if (!open && candidate.state === "found") {
    throw new PlanError(409, "NOT_READ", "Primero abra esa página para ver sus medidas.");
  }
  if (!open) throw new PlanError(409, "SITE", "Primero permita abrir ese sitio.");

  const dims = input.dims ?? candidate.dims;
  const files = await bringFiles(
    db,
    member,
    { ...candidate, dims },
    site,
    { photo: true, model: true },
    downloads,
  );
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
      dims_mm: dims as unknown as Json,
      dims_source: input.dims ? null : candidate.dimsSource,
      photo_asset_id: files.photo,
      model_asset_id: files.model,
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
  const product = await getProduct(db, member, data.id);
  return { product, repeated: false, missing: missingOf(candidate, product) };
}

/** Un producto que ya estaba: se le agrega el archivo que la primera vez no bajó. */
async function complete(
  db: Db,
  member: Member,
  id: string,
  candidate: Candidate | null,
  site: string,
  downloads: Downloads,
): Promise<Saved> {
  const product = await getProduct(db, member, id);
  const missing = candidate ? missingOf(candidate, product) : [];
  if (!candidate || missing.length === 0 || product.confirmed) {
    return { product, repeated: true, missing };
  }
  const want = { photo: missing.includes("photo"), model: missing.includes("model") };
  // Mandan las medidas guardadas: una persona pudo corregirlas.
  const known = { ...candidate, dims: product.dims ?? candidate.dims };
  const { photo, model } = await bringFiles(db, member, known, site, want, downloads);
  if (photo === null && model === null) return { product, repeated: true, missing };
  const { error } = await db
    .from("catalog_item")
    .update({
      ...(photo === null ? {} : { photo_asset_id: photo }),
      ...(model === null ? {} : { model_asset_id: model }),
    })
    .eq("id", id)
    .eq("org_id", member.orgId)
    .eq("status", "draft");
  if (error) throw unavailable();
  const next = await getProduct(db, member, id);
  return { product: next, repeated: true, missing: missingOf(candidate, next) };
}

const missingOf = (candidate: Candidate, product: Product): Saved["missing"] => [
  ...(candidate.photo && !product.photo ? (["photo"] as const) : []),
  ...(candidate.file && !product.model3d ? (["model"] as const) : []),
];

/** Baja y guarda los archivos pedidos. null: no había, no bajó o no es lo que decía ser. */
async function bringFiles(
  db: Db,
  member: Member,
  candidate: Candidate,
  site: string,
  want: { photo: boolean; model: boolean },
  { download = fetchFile, downloadHaven = downloadPolyHaven, convert = convertFile }: Downloads,
): Promise<{ photo: string | null; model: string | null }> {
  const { photo, file, origin } = candidate;
  const [photoBytes, modelBytes] = await Promise.all([
    photo && want.photo ? download(photo, { max: PHOTO_MAX }) : null,
    !file || !want.model
      ? null
      : origin === "polyhaven"
        ? downloadHaven(file.url, MODEL_MAX).catch(() => null)
        : download(file.url, { max: MODEL_MAX, allowed: (next) => siteOf(next) === site }),
  ]);
  const [photoId, modelId] = await Promise.all([
    photoBytes && storeFile(db, member, candidate, "photo", photoBytes),
    modelBytes && storeFile(db, member, candidate, "model", modelBytes, convert),
  ]);
  return { photo: photoId, model: modelId };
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
  convert?: typeof convertFile,
): Promise<string | null> {
  const format = formatOf(bytes);
  if (format === null || (kind === "photo") !== Object.hasOwn(IMAGE_TYPES, format)) return null;
  const original = await upload(db, member, bytes, format);
  if (original === null) return null;
  // El original se guarda siempre. Si se pudo convertir, lo que se abre es el GLB.
  const glb = kind === "model" ? await convert?.(bytes, format, candidate.dims) : null;
  const bounds = glb ? readyBounds(glb) : format === "glb" ? readyBounds(bytes) : null;
  const converted = glb && bounds ? await upload(db, member, glb, "glb") : null;
  const path = converted ?? original;
  const meta = converted
    ? { format: "glb", bounds, original: { format, path: original, sha256: sha256(bytes) } }
    : { format, ...(format === "glb" ? { bounds } : {}) };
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
      sha256: sha256(converted && glb ? glb : bytes),
      meta: meta as unknown as Json,
      provisional: true,
    })
    .select("id")
    .single();
  return error || !data ? null : data.id;
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** Dónde quedó el archivo. null: no se pudo guardar. */
async function upload(
  db: Db,
  member: Member,
  bytes: Uint8Array,
  format: string,
): Promise<string | null> {
  const path = `${member.orgId}/library/${randomUUID()}.${format}`;
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, {
    contentType: IMAGE_TYPES[format] ?? "application/octet-stream",
    upsert: false,
  });
  return error ? null : path;
}
