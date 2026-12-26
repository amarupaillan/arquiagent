import "server-only";

import { z } from "zod";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { openItemFile } from "./intake/keep";
import { isCad, readViews } from "./read-cad";
import { getProduct, sha256, upload } from "./store";
import { likelyView, PlanSymbol, symbolOf, Turn, unitFor, type Views } from "./symbol";
import type { Dims } from "./types";

export const SymbolChoice = z.strictObject({
  file: z.uuid(),
  view: z.number().int().min(0).max(50),
  turn: Turn,
});
export type SymbolChoice = z.infer<typeof SymbolChoice>;

export interface SavedSymbol {
  /** Id del archivo. No cambia nunca: otro dibujo es otro id. */
  id: string;
  symbol: PlanSymbol;
}

const unavailable = (): PlanError =>
  new PlanError(503, "UNAVAILABLE", "No pude guardar el dibujo. Vuelva a intentarlo.");
const refused = (message: string): PlanError => new PlanError(422, "SYMBOL", message);

/** Las vistas de un dibujo plano del equipo, y cuál parece ser la de arriba. */
export async function viewsOf(
  db: Db,
  member: Member,
  item: string,
  file: string,
  read = readViews,
): Promise<Views & { dims: Dims; likely: { view: number; turn: Turn } | null }> {
  const { dims } = await getProduct(db, member, item);
  if (dims === null) {
    throw refused("Primero complete las medidas del equipo: con ellas se comprueba el dibujo.");
  }
  const { blob, format } = await openItemFile(db, member, item, file);
  if (!isCad(format)) throw refused("Ese archivo no es un dibujo DWG ni DXF.");
  const found = await read(new Uint8Array(await blob.arrayBuffer()), format);
  if ("why" in found) {
    throw refused(
      found.why === "too_heavy"
        ? "Ese dibujo tiene demasiado detalle. Pida al fabricante solo la vista desde arriba."
        : "No pude leer ese dibujo. Pida al fabricante la vista desde arriba en DXF.",
    );
  }
  if (found.views.length === 0) throw refused("Ese archivo no trae líneas que sirvan de dibujo.");
  return { ...found, dims, likely: likelyView(found, dims) };
}

/** Guarda la vista elegida como el dibujo en planta del equipo. Reemplaza a la anterior sin borrarla. */
export async function keepSymbol(
  db: Db,
  member: Member,
  item: string,
  { file, view: at, turn }: SymbolChoice,
  read = readViews,
): Promise<SavedSymbol> {
  const { unit, views, dims } = await viewsOf(db, member, item, file, read);
  const view = views[at];
  if (!view) throw refused("Esa vista no está en el dibujo.");
  const mm = unitFor(view, unit, turn, dims);
  if (mm === null) {
    throw refused("Esa vista no calza con las medidas del equipo: tiene que ser la de arriba.");
  }
  const symbol = PlanSymbol.parse(symbolOf(view, mm, turn));
  const bytes = new TextEncoder().encode(JSON.stringify(symbol));
  const path = await upload(db, member, bytes, "json");
  if (path === null) throw unavailable();
  const { data, error } = await db
    .from("asset")
    .insert({
      org_id: member.orgId,
      kind: "model",
      name: "Dibujo en planta",
      license: "manufacturer",
      storage_path: path,
      sha256: sha256(bytes),
      meta: {
        format: SYMBOL_FORMAT,
        item,
        symbol: { from: file, view: at, turn, by: member.userId },
      } as unknown as Json,
      provisional: true,
    })
    .select("id")
    .single();
  if (error || !data) throw unavailable();
  return { id: data.id, symbol };
}
/** Así se distingue de los archivos que trajo la persona. */
export const SYMBOL_FORMAT = "symbol";

/** El último dibujo en planta que se eligió. null: no tiene. */
export async function symbolFor(db: Db, member: Member, item: string): Promise<SavedSymbol | null> {
  const { data, error } = await db
    .from("asset")
    .select("id, storage_path")
    .eq("org_id", member.orgId)
    .eq("meta->>item", item)
    .eq("meta->>format", SYMBOL_FORMAT)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw unavailable();
  const [row] = data;
  if (!row) return null;
  const { data: blob } = await db.storage.from("assets").download(row.storage_path);
  if (!blob) throw unavailable();
  const symbol = PlanSymbol.safeParse(JSON.parse(await blob.text()));
  return symbol.success ? { id: row.id, symbol: symbol.data } : null;
}
