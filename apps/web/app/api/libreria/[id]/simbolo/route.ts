import { z } from "zod";

import { jsonError } from "../../../../../lib/http";
import { keepSymbol, SymbolChoice, viewsOf } from "../../../../../lib/library/symbol-store";
import { withDrawer } from "../../../../../lib/plans/api";

type Context = { params: Promise<{ id: string }> };

export const maxDuration = 90;

const missing = (): Response => jsonError(404, "NOT_FOUND", "Ese producto no está.");

/** Las vistas que trae un dibujo del equipo (`?archivo=`), para elegir la de arriba. */
export async function GET(request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = z.uuid().safeParse((await context.params).id);
    const file = z.uuid().safeParse(new URL(request.url).searchParams.get("archivo"));
    if (!id.success || !file.success) return missing();
    return Response.json(await viewsOf(db, member, id.data, file.data));
  });
}

/** Guarda la vista elegida como su dibujo en planta. */
export async function POST(request: Request, context: Context): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) return missing();
    const choice = SymbolChoice.safeParse(await request.json().catch(() => null));
    if (!choice.success) return jsonError(400, "INVALID", "Elija una de las vistas.");
    return Response.json(await keepSymbol(db, member, id.data, choice.data), { status: 201 });
  });
}
