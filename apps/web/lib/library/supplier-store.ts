import "server-only";

import type { Member } from "../auth/session";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { type Web, WebError } from "./firecrawl";
import { plain } from "./kinds";
import { titleOf } from "./page";
import { isNever, publicUrl, siteOf } from "./sites";
import { knownSupplier, nameOfSite, siteIn, SUGGESTED, type Supplier } from "./suppliers";

/** Cada proveedor cuesta por separado en cada búsqueda. */
export const MAX_SUPPLIERS = 12;
export const NAME_MAX = 60;

const unavailable = (): PlanError =>
  new PlanError(503, "UNAVAILABLE", "No pude abrir la lista de empresas. Vuelva a intentarlo.");

/** Las empresas en cuyos sitios se busca. Un sitio permitido sin nombre no es un proveedor. */
export async function listSuppliers(db: Db, member: Member): Promise<Supplier[]> {
  const { data, error } = await db
    .from("source_allowlist")
    .select("domain, name, purpose")
    .eq("org_id", member.orgId);
  if (error) throw unavailable();
  return data
    .flatMap(({ domain, name, purpose }) =>
      name !== null && purpose === "catalog" ? [{ site: domain, name }] : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Las principales que todavía no están en la lista. */
export const suggestedFor = (suppliers: readonly Supplier[]): Supplier[] =>
  SUGGESTED.filter((item) => !suppliers.some((other) => other.site === item.site));

/** Agrega una empresa, o le cambia el nombre si ya estaba. Con esto su sitio queda permitido (D20). */
export async function addSupplier(db: Db, member: Member, supplier: Supplier): Promise<Supplier> {
  const { site, name } = supplier;
  const now = await listSuppliers(db, member);
  if (now.length >= MAX_SUPPLIERS && !now.some((item) => item.site === site)) {
    throw new PlanError(
      409,
      "FULL",
      `Caben ${MAX_SUPPLIERS} empresas. Quite una para agregar otra.`,
    );
  }
  const { error } = await db
    .from("source_allowlist")
    .insert({ org_id: member.orgId, domain: site, purpose: "catalog", name });
  if (!error) return supplier;
  if (error.code !== "23505") throw unavailable();
  const { data, error: failed } = await db
    .from("source_allowlist")
    .update({ name })
    .eq("org_id", member.orgId)
    .eq("domain", site)
    .eq("purpose", "catalog")
    .select("domain");
  if (failed) throw unavailable();
  if (data.length === 0) {
    throw new PlanError(409, "SITE", "Ese sitio está permitido solo para otra cosa.");
  }
  return supplier;
}

/** Deja de buscar en esa empresa. Lo que ya se guardó de ella sigue en la librería. */
export async function removeSupplier(db: Db, member: Member, site: string): Promise<void> {
  const { data, error } = await db
    .from("source_allowlist")
    .delete()
    .eq("org_id", member.orgId)
    .eq("domain", site)
    .eq("purpose", "catalog")
    .select("domain");
  if (error) throw unavailable();
  if (data.length === 0) throw new PlanError(404, "NOT_FOUND", "Esa empresa no está en la lista.");
}

/** Una empresa que se nombró y no se sabe cuál es su sitio: la persona elige. */
export interface Unsure {
  name: string;
  options: Array<{ site: string; title: string }>;
  /** Por qué no hay opciones, si no hay. */
  why: "not_connected" | "limit" | "failed" | "nothing" | null;
}

const MAX_SITES = 4;

/** De lo que se dijo a una empresa con su sitio. Adivinar el sitio sería permitir uno ajeno. */
export async function whichSupplier(
  text: string,
  web: Web | null,
  listed: readonly Supplier[] = [],
): Promise<Supplier | Unsure> {
  const now = listed.find((item) => plain(item.name) === plain(text));
  if (now) return now;
  const site = siteIn(text);
  if (site) return { site, name: nameOfSite(site) };
  const known = knownSupplier(text);
  if (known) return known;
  const name = text.trim().slice(0, NAME_MAX);
  if (!web) return { name, options: [], why: "not_connected" };
  try {
    const results = await web.search(`${name} commercial kitchen equipment manufacturer`);
    const options = new Map<string, string>();
    for (const { url: raw, title } of results) {
      const url = publicUrl(raw);
      if (!url || isNever(url) || options.has(siteOf(url))) continue;
      options.set(siteOf(url), titleOf(title || url.hostname));
    }
    const found = [...options].slice(0, MAX_SITES).map(([key, title]) => ({ site: key, title }));
    return { name, options: found, why: found.length > 0 ? null : "nothing" };
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    return { name, options: [], why: error.reason };
  }
}
