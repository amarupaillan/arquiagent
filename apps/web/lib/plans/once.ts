/**
 * Un pedido repetido no se hace dos veces. Si el wifi se cae justo después de guardar, la pantalla no
 * sabe que quedó hecho y lo manda de nuevo con el mismo número: aquí se le contesta lo mismo que la
 * primera vez. Vive en memoria porque la app corre en un solo proceso (docs/RIESGOS.md).
 */
export const REQUEST_ID = "x-request-id";
export const REPEATED = "x-repeated";

const KEEP_MS = 10 * 60_000;
const MAX = 200;
const VALID = /^[\w-]{16,64}$/;

interface Kept {
  at: number;
  reply: Promise<{ status: number; body: string }>;
}
const shared = globalThis as { arquiagentAnswers?: Map<string, Kept> };
const answers = (shared.arquiagentAnswers ??= new Map());

export function once<C extends { member: { userId: string } }>(
  request: Request,
  handler: (context: C) => Promise<Response>,
): (context: C) => Promise<Response> {
  return async (context) => {
    const id = request.headers.get(REQUEST_ID);
    if (id === null || !VALID.test(id)) return handler(context);
    const key = `${context.member.userId} ${new URL(request.url).pathname} ${id}`;
    const known = answers.get(key);
    if (known && Date.now() - known.at < KEEP_MS) return json(await known.reply, true);

    const reply = handler(context).then(async (response) => ({
      status: response.status,
      body: await response.text(),
    }));
    answers.delete(key);
    answers.set(key, { at: Date.now(), reply });
    // El más antiguo es el primero que entró.
    while (answers.size > MAX) answers.delete(answers.keys().next().value as string);
    try {
      const done = await reply;
      // Lo que no se hizo sí se puede intentar de nuevo.
      if (done.status >= 400) answers.delete(key);
      return json(done, false);
    } catch (error) {
      answers.delete(key);
      throw error;
    }
  };
}

const json = ({ status, body }: { status: number; body: string }, repeated: boolean): Response =>
  new Response(body, {
    status,
    headers: { "Content-Type": "application/json", ...(repeated ? { [REPEATED]: "1" } : {}) },
  });
