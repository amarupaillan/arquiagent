import { jsonError } from "../../../../lib/http";
import { outside } from "../../../../lib/library/outside";
import { searchProducts } from "../../../../lib/library/store";
import { withDrawer } from "../../../../lib/plans/api";
import { readMessageForm } from "../../../../lib/plans/message-form";
import { once } from "../../../../lib/plans/once";

const MAX_TEXT = 200;

/** Busca un producto afuera, por su nombre (`said`), una foto (`photo`) o las dos cosas. Con `where=suppliers`, en sus empresas; con `price=1`, también cuánto vale. */
export async function POST(request: Request): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      const data = await request.formData().catch(() => null);
      if (!data) return jsonError(400, "INVALID", "No entendí esa búsqueda.");
      const form = await readMessageForm(data);
      if (!form.ok) return jsonError(400, "INVALID", form.message);
      const { said, photo } = form.value;
      if (said.length > MAX_TEXT) {
        return jsonError(400, "INVALID", `Escríbalo más corto (máximo ${MAX_TEXT} letras).`);
      }
      const at = data.get("where") === "suppliers" ? ("suppliers" as const) : undefined;
      const price = data.get("price") === "1";
      return Response.json(
        await searchProducts(db, member, { text: said, photo, at, price }, outside(member)),
      );
    }),
  );
}
