import "server-only";

import type { Member } from "../auth/session";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { type Outside, searchProducts, type SearchResult } from "./store";
import { addSupplier, listSuppliers, type Unsure, whichSupplier } from "./supplier-store";
import { readAsk, type Supplier } from "./suppliers";

export interface Told {
  /** La lista completa, como quedó. */
  suppliers: Supplier[];
  added: Supplier[];
  /** Empresas que se nombraron y falta decir cuál es su sitio. */
  unsure: Unsure[];
  /** Una por cada cosa que se pidió buscar. */
  searches: SearchResult[];
}

/**
 * "Estas son las empresas: True, Rational y Unox. Busca abatidores." Anota las empresas y busca en
 * sus sitios. No guarda ningún producto: eso lo elige la persona.
 */
export async function tellFinder(
  db: Db,
  member: Member,
  said: string,
  outside: Outside,
): Promise<Told> {
  const before = await listSuppliers(db, member);
  const ask = readAsk(said, before);
  if (ask.companies.length === 0 && ask.wanted.length === 0) {
    throw new PlanError(
      400,
      "UNCLEAR",
      "No le entendí. Diga las empresas, o qué equipo busco. Por ejemplo: busca hornos combi en Unox.",
    );
  }
  const named = await Promise.all(ask.companies.map((name) => whichSupplier(name, outside.web)));
  const isNew = (item: Supplier): boolean => !before.some((other) => other.site === item.site);
  // Nombrar una empresa para buscar en ella también la agrega.
  const wantedSites = [...named.flatMap((item) => ("site" in item ? [item] : [])), ...ask.only];
  const added = [...new Map(wantedSites.filter(isNew).map((item) => [item.site, item])).values()];
  for (const item of added) await addSupplier(db, member, item);

  const unsure = named.flatMap((item) => ("site" in item ? [] : [item]));
  const suppliers = await listSuppliers(db, member);
  const searches: SearchResult[] = [];
  // Solo falta saber el sitio de las empresas: primero se elige y después se busca.
  if (suppliers.length > 0 || unsure.length === 0) {
    const at = ask.only.length > 0 ? ask.only : "suppliers";
    for (const text of ask.wanted) {
      searches.push(await searchProducts(db, member, { text, photo: null, at }, outside));
    }
  }
  return { suppliers, added, unsure, searches };
}
