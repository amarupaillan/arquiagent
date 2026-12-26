import "server-only";

import { saysUnits } from "@arquiagent/model-convert";
import type { ModelBounds } from "@arquiagent/scene-core";
import { z } from "zod";

import type { Member } from "../../auth/session";
import type { Database, Json } from "../../database.types";
import { PlanError } from "../../plans/errors";
import { oneAtATime } from "../../plans/jobs";
import type { Db } from "../../plans/store";
import { convertFile, type Told } from "../convert-file";
import { readDims } from "../dims";
import { formatOf, IMAGE_TYPES } from "../fetch-file";
import { readyBounds } from "../glb";
import { isSame } from "../goal";
import { kindOf, plain } from "../kinds";
import { codesOf } from "../model-code";
import { isCad } from "../read-cad";
import { NEEDS, readNeeds } from "../portal/needs";
import { keyOfItem } from "../portal/agent/gather";
import { MIN_PERMISSION } from "../portal/written";
import { ROWS } from "../sheets";
import {
  DimsInput,
  FileMeta,
  FROM_MODEL,
  getProduct,
  listProducts,
  MODEL_MAX,
  PHOTO_MAX,
  sha256,
  upload,
  savedAs,
  sameProduct,
} from "../store";
import type { Product } from "../types";

/** Un archivo que trae la persona, y para qué equipo es. */
export const IntakeRequest = z.strictObject({
  target: z.union([
    z.strictObject({ product: z.uuid() }),
    /** Uno de la lista de los más usados, que todavía no está en la librería. */
    z.strictObject({ sheet: z.string().max(2200) }),
    z.strictObject({
      brand: z.string().trim().min(1).max(60),
      model: z.string().trim().min(1).max(80),
      name: z.string().trim().max(120),
    }),
  ]),
  /** Quién de la marca dio el permiso y cuándo. */
  permission: z.string().trim().min(MIN_PERMISSION).max(300),
  /** Cómo se llamaba, con sus carpetas. */
  path: z.string().max(500),
  /** Lo que dice un PDF. */
  text: z.string().max(200_000).optional(),
});
export type IntakeRequest = z.infer<typeof IntakeRequest>;

export interface Kept {
  product: { id: string; name: string };
  kind: "model" | "photo" | "datasheet";
  /** Ese archivo ya estaba en ese equipo. */
  repeated: boolean;
  /** Es un 3D y la maqueta lo abre. */
  ready: boolean;
  /** Es un DWG o un DXF sin volumen: un dibujo, y no un 3D. */
  flat: boolean;
  /** Algo que la persona tiene que saber. */
  note: string | null;
}

export interface ItemFile {
  id: string;
  kind: Kept["kind"];
  format: string;
  flat: boolean;
  /** Cómo se llamaba. */
  file: string;
  /** Quién dio el permiso y cuándo, como lo escribió la persona. */
  permission: string | null;
}

const Stored = z.object({
  format: z.string(),
  file: z.string().default(""),
  original: z.object({ format: z.string() }).optional().catch(undefined),
  told: z.string().optional().catch(undefined),
  permission: z.object({ said: z.string() }).optional().catch(undefined),
});
const KINDS: readonly string[] = ["model", "photo", "datasheet"];

/** Todo lo que se trajo a mano para un equipo: fotos, fichas y 3D. */
export async function filesFor(db: Db, member: Member, item: string): Promise<ItemFile[]> {
  const { data, error } = await db
    .from("asset")
    .select("id, kind, meta")
    .eq("org_id", member.orgId)
    .eq("meta->>item", item)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw unavailable();
  return data.flatMap(({ id, kind, meta }) => {
    const said = Stored.safeParse(meta);
    // Su dibujo en planta lo hizo la app con uno de estos archivos.
    if (!said.success || !KINDS.includes(kind) || said.data.format === "symbol") return [];
    const { format, file, original, permission, told } = said.data;
    const name = file.split("/").at(-1) ?? "";
    return [
      {
        id,
        kind: kind as Kept["kind"],
        format: original?.format ?? format,
        flat: told === "flat",
        file: name,
        permission: permission?.said ?? null,
      },
    ];
  });
}

/** El archivo tal como se trajo. */
export async function openItemFile(
  db: Db,
  member: Member,
  item: string,
  id: string,
): Promise<{ blob: Blob; format: string }> {
  const { data, error } = await db
    .from("asset")
    .select("storage_path, meta")
    .eq("id", id)
    .eq("org_id", member.orgId)
    .eq("meta->>item", item)
    .maybeSingle();
  const meta = FileMeta.safeParse(data?.meta);
  if (error) throw unavailable();
  if (!data || !meta.success) throw new PlanError(404, "NOT_FOUND", "Ese archivo no existe.");
  const { original, format } = meta.data;
  const { data: blob } = await db.storage
    .from("assets")
    .download(original?.path ?? data.storage_path);
  if (!blob) throw unavailable();
  return { blob, format: original?.format ?? format };
}

interface Deps {
  convert?: typeof convertFile;
  /** Si no lo trajo la persona: la página donde estaba y de dónde se bajó. */
  from?: { page: string; url: string };
}

const unavailable = (): PlanError =>
  new PlanError(503, "UNAVAILABLE", "No pude guardar el archivo. Vuelva a intentarlo.");
const refused = (message: string): PlanError => new PlanError(422, "FILE", message);

/** Guarda un archivo en su equipo, y crea el equipo si no estaba. Repetirlo no duplica nada. */
export async function keepFile(
  db: Db,
  member: Member,
  bytes: Uint8Array,
  { target, permission, path, text }: IntakeRequest,
  { convert = convertFile, from }: Deps = {},
): Promise<Kept> {
  const { kind, format } = kindOfBytes(bytes, path);
  const product = await oneAtATime("libreria:guardar", () => productFor(db, member, target));
  const about = { id: product.id, name: product.name };
  const hash = sha256(bytes);
  // Un DWG o un DXF puede ser el plano: se guarda, y cuenta como el 3D del equipo si tiene volumen.
  const solid = (ready: boolean, told?: Told): boolean =>
    !isCad(format) || ready || (told !== "flat" && /3-?d/i.test(path));
  const before = await alreadyIn(db, member, product.id, hash);
  if (before) {
    // Si la vez anterior se cortó antes de anotarlo en el equipo, queda anotado ahora.
    await link(db, member, product.id, {
      kind,
      id: solid(before.ready, before.told) ? before.id : null,
      ready: before.ready,
    });
    return {
      product: about,
      kind,
      repeated: true,
      ready: before.ready,
      flat: before.told === "flat",
      note: null,
    };
  }

  const original = await upload(db, member, bytes, format);
  if (original === null) throw unavailable();
  let told: Told | undefined;
  const glb =
    kind === "model" ? await convert(bytes, format, product.dims, (said) => (told = said)) : null;
  const bounds = kind !== "model" ? null : readyBounds(glb ?? (format === "glb" ? bytes : EMPTY));
  const converted = glb && bounds ? await upload(db, member, glb, "glb") : null;
  const { data, error } = await db
    .from("asset")
    .insert({
      org_id: member.orgId,
      kind,
      name: product.name,
      license: "manufacturer",
      attribution: product.brand,
      ...(from ? { source_url: from.page } : {}),
      storage_path: converted ?? original,
      sha256: converted && glb ? sha256(glb) : hash,
      meta: {
        format: converted ? "glb" : format,
        ...(kind === "model" ? { bounds } : {}),
        ...(converted ? { original: { format, path: original, sha256: hash } } : {}),
        ...(told ? { told } : {}),
        item: product.id,
        file: path.slice(-200),
        ...(from ? { from: from.url } : {}),
        permission: { said: permission, by: member.userId, at: new Date().toISOString() },
      } as unknown as Json,
      provisional: true,
    })
    .select("id")
    .single();
  if (error || !data) throw unavailable();

  const ready = bounds !== null;
  // Un OBJ, un STL o un 3DS nunca dicen en qué unidad están, y a un 3D incompleto le puede faltar la
  // pata o el ducto: de ahí no sale una medida.
  const hasUnits = saysUnits(bytes, format);
  const measures = hasUnits && told !== "partial";
  await link(db, member, product.id, {
    kind,
    id: solid(ready, told) ? data.id : null,
    ready,
    size: bounds && measures ? sizeOf(bounds) : null,
    facts: text ? factsIn(text, product, path) : null,
  });
  return {
    product: about,
    kind,
    repeated: false,
    ready,
    flat: told === "flat",
    note: noteOf(kind, format, ready, hasUnits, told, product),
  };
}
const EMPTY = new Uint8Array();

/** Las medidas del 3D, que viene en metros y con el alto en Y. Todas o ninguna. */
function sizeOf({ min, max }: ModelBounds): Product["dims"] {
  const [w, h, d] = [0, 1, 2].map((axis) =>
    Math.round(((max[axis] ?? 0) - (min[axis] ?? 0)) * 1000),
  );
  const dims = DimsInput.safeParse({ w, d, h });
  return dims.success ? dims.data : null;
}

/** Manda lo que el archivo trae adentro. El nombre solo se mira donde el contenido no alcanza. */
function kindOfBytes(bytes: Uint8Array, path: string): { kind: Kept["kind"]; format: string } {
  if (bytes.byteLength === 0) throw refused("Está vacío.");
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) {
    return { kind: "datasheet", format: "pdf" };
  }
  const format = formatOf(bytes);
  if (format !== null && Object.hasOwn(IMAGE_TYPES, format)) {
    if (bytes.byteLength > PHOTO_MAX) throw refused("La foto pesa más de 10 MB.");
    return { kind: "photo", format };
  }
  // Un documento de Word antiguo viene en el mismo envoltorio que una familia de Revit.
  const revit = format !== "rfa" || /\.rfa$/i.test(path);
  if (format === null || format === "zip" || !revit) {
    throw refused("No es una foto, un PDF ni un 3D que conozca, o está dañado.");
  }
  if (bytes.byteLength > MODEL_MAX) throw refused("Pesa más de 50 MB.");
  return { kind: "model", format };
}

function noteOf(
  kind: Kept["kind"],
  format: string,
  ready: boolean,
  hasUnits: boolean,
  told: Told | undefined,
  { confirmed, dims }: Product,
): string | null {
  if (told === "flat") {
    return "Es un dibujo plano, sin volumen: no cuenta como su 3D. En su ficha puede usarlo como su dibujo en planta.";
  }
  if (told === "apart") {
    return "Guardé el GLTF, pero sus datos están en otros archivos y no lo pude abrir. Sirve el GLB, que trae todo junto.";
  }
  if (told === "broken" || told === "heavy") {
    const why =
      told === "broken"
        ? "puede estar dañado, no traer un cuerpo 3D o ser de una versión que no leo. Pida al fabricante el 3D en STEP"
        : "tiene más detalle del que la maqueta puede mostrar. Pida al fabricante una versión simplificada";
    return `Guardé el ${format.toUpperCase()} original, pero no lo pude abrir: ${why}. Mientras tanto, el equipo se ve como antes.`;
  }
  if (kind === "model" && !ready) {
    const said = `Guardé el ${format.toUpperCase()} original, pero no pude pasarlo a la maqueta. El equipo se sigue viendo como antes.`;
    // Esos dos solo los abre su propio programa.
    return format === "rfa" || format === "skp"
      ? `${said} Si el fabricante lo tiene en STEP o en DWG 3D, tráigalo también.`
      : said;
  }
  if (told === "partial") {
    const said = "Al convertirlo se perdieron algunas partes. El original quedó completo.";
    return dims ? said : `${said} Por eso no tomé sus medidas: tráigame su ficha o escríbalas.`;
  }
  if (kind === "model" && !hasUnits && dims === null) {
    return `Este ${format.toUpperCase()} no dice en qué unidad está: no tomé sus medidas. Tráigame su ficha o escríbalas.`;
  }
  if (told === "unitless" && dims === null) {
    return "El archivo no dice en qué unidad está. Lo leí en milímetros: revise sus medidas.";
  }
  // Un producto confirmado no se cambia: el archivo queda guardado junto a él.
  return confirmed && kind !== "photo"
    ? "Ese equipo ya está confirmado: guardé el archivo sin cambiar el equipo."
    : null;
}

async function alreadyIn(
  db: Db,
  member: Member,
  item: string,
  hash: string,
): Promise<{ id: string; ready: boolean; told: Told | undefined } | null> {
  for (const column of ["sha256", "meta->original->>sha256"] as const) {
    const { data, error } = await db
      .from("asset")
      .select("id, meta")
      .eq("org_id", member.orgId)
      .eq("meta->>item", item)
      .eq(column, hash)
      .limit(1);
    if (error) throw unavailable();
    const [file] = data;
    if (file) {
      const meta = FileMeta.safeParse(file.meta);
      return {
        id: file.id,
        ready: meta.success && meta.data.bounds !== null,
        told: meta.data?.told,
      };
    }
  }
  return null;
}

/** El equipo del archivo. Los de la lista entran con su ficha; uno nuevo, solo con marca y modelo. */
async function productFor(
  db: Db,
  member: Member,
  target: IntakeRequest["target"],
): Promise<Product> {
  if ("product" in target) {
    const product = await getProduct(db, member, target.product);
    if (product.brand === null) {
      throw new PlanError(
        409,
        "OWN",
        "Ese producto no tiene marca. Elija otro o agréguelo como nuevo.",
      );
    }
    return product;
  }
  const row =
    "sheet" in target
      ? ROWS.find((item) => item.row.source_key === target.sheet)?.row
      : freshRow(target);
  if (!row) throw new PlanError(404, "NOT_FOUND", "Ese equipo no está en la lista.");
  // Pudo entrar mientras se elegía, o por otro camino con otra dirección.
  const { brand, model } = row;
  const there = (await listProducts(db, member)).find((item) => isSame({ brand, model }, item));
  return there ?? addItem(db, member, row);
}

type NewItem = Omit<
  Database["public"]["Tables"]["catalog_item"]["Insert"],
  "org_id" | "requirements"
> & {
  source_key: string;
  requirements: readonly unknown[];
};

/** Guarda un equipo por confirmar. Si su clave ya estaba, es ese. */
export async function addItem(db: Db, member: Member, row: NewItem): Promise<Product> {
  const { error } = await db.from("catalog_item").insert({
    ...row,
    org_id: member.orgId,
    requirements: row.requirements as unknown as Json,
  });
  if (error && error.code !== "23505") throw unavailable();
  const { data } = await db
    .from("catalog_item")
    .select("id")
    .eq("org_id", member.orgId)
    .eq("source_key", row.source_key)
    .maybeSingle();
  if (!data) throw unavailable();
  return getProduct(db, member, data.id);
}

export function freshRow({
  brand,
  model,
  name,
}: Extract<IntakeRequest["target"], { brand: string }>) {
  // "horno" es "horno HL-600": así se distingue de los otros hornos.
  const label = !name
    ? `${brand} ${model}`
    : plain(name).includes(plain(model))
      ? name
      : `${name} ${model}`;
  const kind = kindOf(label);
  return {
    name: label.slice(0, 120),
    category: kind?.category ?? "equipo",
    family: kind?.family ?? "equipment",
    mount: kind?.mount ?? null,
    brand,
    model,
    requirements: [],
    // La base lo deja "sin certificar": un archivo en la mano no dice de qué página salió.
    source_key: `hand:${plain(`${brand} ${model}`).replaceAll(" ", "-")}`,
  };
}

export interface Facts {
  dims: Product["dims"];
  dimsSource: string | null;
  needs: Array<{ type: string; spec: string; source: string }>;
}
/** Lo que dice su ficha. Si el PDF no nombra el modelo, no se sabe si habla de él. */
function factsIn(text: string, { model, name }: Product, path: string): Facts | null {
  const said = plain(text).replaceAll(" ", "");
  if (![...codesOf(model ?? name)].some((code) => code !== "" && said.includes(code))) return null;
  const { dims, source } = readDims(text);
  const from = path.split("/").at(-1) ?? path;
  const types: readonly string[] = NEEDS;
  return {
    dims,
    dimsSource: source?.slice(0, 500) ?? null,
    needs: readNeeds(text).flatMap(({ type, spec, source: quote }) =>
      spec !== null && types.includes(type) ? [{ type, spec, source: `${from} · ${quote}` }] : [],
    ),
  };
}

/** Anota el archivo en el equipo, si le faltaba. Lo que ya tiene no se reemplaza por algo peor. */
export async function link(
  db: Db,
  member: Member,
  id: string,
  file: {
    kind: Kept["kind"];
    id: string | null;
    ready?: boolean;
    facts?: Facts | null;
    /** Lo que mide su 3D. Vale mientras no se sepa lo que dice su ficha. */
    size?: Product["dims"];
  },
): Promise<void> {
  await oneAtATime("libreria:guardar", async () => {
    const now = await getProduct(db, member, id);
    if (now.confirmed) return;
    const { data: row, error: unread } = await db
      .from("catalog_item")
      .select("datasheet_asset_id, dims_source")
      .eq("id", id)
      .eq("org_id", member.orgId)
      .maybeSingle();
    if (unread || !row) throw unavailable();
    const better = !now.model3d || (file.ready === true && !now.model3d.ready);
    const change = {
      ...(file.id && file.kind === "photo" && !now.photo ? { photo_asset_id: file.id } : {}),
      ...(file.id && file.kind === "model" && better ? { model_asset_id: file.id } : {}),
      ...(file.id && file.kind === "datasheet" && !row.datasheet_asset_id
        ? { datasheet_asset_id: file.id }
        : {}),
      ...(file.facts?.dims && (now.dims === null || row.dims_source === FROM_MODEL)
        ? { dims_mm: file.facts.dims as unknown as Json, dims_source: file.facts.dimsSource }
        : file.size && now.dims === null
          ? { dims_mm: file.size as unknown as Json, dims_source: FROM_MODEL }
          : {}),
      ...(file.facts?.needs.length && !now.facts?.length
        ? { requirements: file.facts.needs as unknown as Json }
        : {}),
    };
    if (Object.keys(change).length === 0) return;
    const { error } = await db
      .from("catalog_item")
      .update(change)
      .eq("id", id)
      .eq("org_id", member.orgId)
      .eq("status", "draft");
    if (error) throw unavailable();
  });
}

/** Lo que se sabe de un equipo por su página en el portal de la marca. */
export interface FromPage extends Facts {
  page: string;
  part: string | null;
  title: string;
  model: string | null;
  category: string;
  family: Product["family"];
  mount: Product["mount"];
}

/** El equipo de una página del portal: el que ya estaba, con los datos que le faltaban, o uno nuevo. */
export async function productOfPage(
  db: Db,
  member: Member,
  item: FromPage,
  brand: string,
): Promise<Product> {
  const key = keyOfItem(item);
  const id = await oneAtATime("libreria:guardar", async () => {
    const find = () => savedAs(db, member, key);
    const before = (await find()) ?? (await sameProduct(db, member, item, brand));
    if (before) return before;
    const { model, title } = item;
    // Con su ficha ya guardada, el portal la completa en vez de hacer otra.
    const listed =
      model === null
        ? undefined
        : (await listProducts(db, member)).find((other) => isSame({ brand, model }, other));
    if (listed) return listed.id;
    const { error } = await db.from("catalog_item").insert({
      org_id: member.orgId,
      name: title,
      category: item.category,
      family: item.family,
      mount: item.mount,
      brand,
      model,
      dims_mm: item.dims as unknown as Json,
      dims_source: item.dimsSource,
      requirements: item.needs as unknown as Json,
      source_url: item.page,
      source_key: key,
    });
    if (error && error.code !== "23505") throw unavailable();
    return find();
  });
  if (!id) throw unavailable();
  await link(db, member, id, { kind: "photo", id: null, facts: item });
  return getProduct(db, member, id);
}

/** Lo que ya se bajó para ese equipo: no se baja de nuevo. */
export async function broughtFor(
  db: Db,
  member: Member,
  item: string,
): Promise<Map<string, { kind: Kept["kind"]; ready: boolean }>> {
  const { data, error } = await db
    .from("asset")
    .select("kind, meta")
    .eq("org_id", member.orgId)
    .eq("meta->>item", item)
    .limit(200);
  if (error) throw unavailable();
  const From = z.object({ from: z.string() });
  return new Map(
    data.flatMap(({ kind, meta }) => {
      const said = From.safeParse(meta);
      const file = FileMeta.safeParse(meta);
      if (!said.success) return [];
      const ready = file.success && file.data.bounds !== null;
      return [[said.data.from, { kind: kind as Kept["kind"], ready }] as const];
    }),
  );
}
