import "server-only";

import type { Member } from "../auth/session";
import type { Json } from "../database.types";
import { PlanError } from "../plans/errors";
import { oneAtATime } from "../plans/jobs";
import type { Db } from "../plans/store";
import { pendingOf } from "./sheets";
import { listProducts } from "./store";

export interface SheetsAdded {
  added: number;
  /** Ya estaban y les faltaban datos que la ficha trae. */
  completed: number;
}

const AT_ONCE = 10;
/** Otra persona lo guardó recién. */
const REPEATED = "23505";

/**
 * Pone en la librería los equipos más usados con su ficha, como borradores. Se puede repetir: lo que ya
 * está no se duplica ni se cambia, solo se le ponen los datos que le faltan. No sale a internet.
 */
export function addSheets(db: Db, member: Member): Promise<SheetsAdded> {
  return oneAtATime("libreria:guardar", async () => {
    const { fresh, lacking } = pendingOf(await listProducts(db, member));
    let added = 0;
    // De a pocos: si se corta, lo que entró queda y la próxima vez sigue con el resto.
    for (let from = 0; from < fresh.length; from += AT_ONCE) {
      const answers = await Promise.all(
        fresh.slice(from, from + AT_ONCE).map((row) =>
          db.from("catalog_item").insert({
            ...row,
            org_id: member.orgId,
            requirements: row.requirements as unknown as Json,
          }),
        ),
      );
      if (answers.some(({ error }) => error && error.code !== REPEATED)) throw unavailable();
      added += answers.filter(({ error }) => !error).length;
    }

    let completed = 0;
    for (const { id, row, dims, facts } of lacking) {
      const { data, error } = await db
        .from("catalog_item")
        .update({
          ...(dims ? { dims_mm: row.dims_mm, dims_source: row.dims_source } : {}),
          ...(facts ? { requirements: row.requirements as unknown as Json } : {}),
        })
        .eq("id", id)
        .eq("org_id", member.orgId)
        .eq("status", "draft")
        .select("id");
      if (error) throw unavailable();
      completed += data.length;
    }
    return { added, completed };
  });
}

const unavailable = (): PlanError =>
  new PlanError(503, "UNAVAILABLE", "No pude guardar las fichas. Vuelva a intentarlo.");
