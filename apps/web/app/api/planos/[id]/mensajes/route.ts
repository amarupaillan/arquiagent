import { jsonError } from "../../../../../lib/http";
import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { readMessageForm } from "../../../../../lib/plans/message-form";
import { sendMessage } from "../../../../../lib/plans/store";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(async ({ db, member }) => {
    const id = planIdOrThrow((await context.params).id);
    const form = await readMessageForm(await request.formData());
    if (!form.ok) return jsonError(400, "INVALID", form.message);
    const { said, photo, seen } = form.value;
    await sendMessage(db, member, id, { said, photo, seen });
    return Response.json({ ok: true }, { status: 202 });
  });
}
