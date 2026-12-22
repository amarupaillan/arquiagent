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
  /** Las que no cupieron en la lista. */
  full: Supplier[];
  /** Empresas que se nombraron y falta decir cuál es su sitio. */
  unsure: Unsure[];
  /** Una por cada cosa que se pidió buscar. */
  searches: SearchResult[];
}

/**
 * "Estas son las empresas: True, Rational y Unox. Busca abatidores." Anota las empresas y busca en
 * sus sitios, o en todo internet si se elige así y la frase no nombra dónde. No guarda ningún producto: eso lo elige la persona.
 */
export async function tellFinder(
  db: Db,
  member: Member,
  said: string,
  outside: Outside,
  where: "suppliers" | "internet" = "suppliers",
): Promise<Told> {
  const before = await listSuppliers(db, member);
  const ask = readAsk(said, before);
  if (ask.removing) {
    throw new PlanError(400, "UNCLEAR", "Para quitar una empresa, tóquela en la lista.");
  }
  if (ask.companies.length === 0 && ask.wanted.length === 0) {
    throw new PlanError(
      400,
      "UNCLEAR",
      "No le entendí. Diga las empresas, o qué equipo busco. Por ejemplo: busca hornos combi en Unox.",
    );
  }
  const names = [...new Set([...ask.companies, ...ask.only])];
  const named = new Map(
    await Promise.all(
      names.map(async (name) => [name, await whichSupplier(name, outside.web, before)] as const),
    ),
  );
  const added: Supplier[] = [];
  const full: Supplier[] = [];
  const unsure: Unsure[] = [];
  // Nombrar una empresa para buscar en ella también la agrega.
  for (const item of named.values()) {
    if (!("site" in item)) unsure.push(item);
    else if (![...before, ...added, ...full].some((other) => other.site === item.site)) {
      try {
        added.push(await addSupplier(db, member, item));
      } catch (error) {
        if (!(error instanceof PlanError) || error.code !== "FULL") throw error;
        full.push(item);
      }
    }
  }
  const suppliers = await listSuppliers(db, member);
  const only = suppliers.filter((item) =>
    ask.only.some((name) => {
      const which = named.get(name);
      return which && "site" in which && which.site === item.site;
    }),
  );
  const everywhere = where === "internet" && ask.only.length === 0;
  const at = ask.only.length > 0 ? only : suppliers;
  const searches: SearchResult[] = [];
  // Si falta saber el sitio de las empresas que nombró, primero se elige y después se busca.
  if (everywhere || at.length > 0 || (unsure.length === 0 && full.length === 0)) {
    for (const text of ask.wanted) {
      const input = { text, photo: null, at: everywhere ? undefined : at };
      searches.push(await searchProducts(db, member, input, outside));
    }
  }
  return { suppliers, added, full, unsure, searches };
}
