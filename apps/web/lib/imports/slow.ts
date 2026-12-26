import { UNEXPECTED } from "../unexpected";

/**
 * Safari corta un pedido si pasa un minuto sin recibir nada, y leer un plano puede demorar más. Si la
 * respuesta tarda, se empieza a contestar con espacios (que en JSON no cuentan) y al final va lo de
 * siempre. A esa altura ya no se puede cambiar el código HTTP: un error llega con 200 y su `error`.
 */
export const SLOW = "x-slow";
const BEAT_MS = 15_000;

export async function keepAlive(work: Promise<Response>, beatMs = BEAT_MS): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), beatMs);
  });
  const quick = await Promise.race([work, late]);
  clearTimeout(timer);
  if (quick) return quick;

  let beat: ReturnType<typeof setInterval> | undefined;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (text: string): void => {
        try {
          if (open) controller.enqueue(encoder.encode(text));
        } catch {
          open = false;
        }
      };
      send(" ");
      beat = setInterval(() => send(" "), beatMs);
      const text = await work
        .then((response) => response.text())
        .catch(() =>
          JSON.stringify({
            error: { code: "UNEXPECTED", message: UNEXPECTED },
          }),
        );
      clearInterval(beat);
      send(text);
      if (open) controller.close();
    },
    cancel() {
      clearInterval(beat);
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, no-transform",
      [SLOW]: "1",
    },
  });
}
