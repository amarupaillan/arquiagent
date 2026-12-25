import { addSheets } from "../../../../../lib/library/sheet-store";
import { withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";

/** Pone en la librería los equipos más usados con su ficha. Repetirlo no los duplica. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => Response.json(await addSheets(db, member))),
  );
}
