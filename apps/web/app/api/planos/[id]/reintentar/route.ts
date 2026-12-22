import { planIdOrThrow, withDrawer } from "../../../../../lib/plans/api";
import { once } from "../../../../../lib/plans/once";
import { retryLast } from "../../../../../lib/plans/store";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withDrawer(
    once(request, async ({ db, member }) => {
      await retryLast(db, member, planIdOrThrow((await context.params).id));
      return Response.json({ ok: true }, { status: 202 });
    }),
  );
}
