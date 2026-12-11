/** Página mínima para avisar en una pestaña que se abrió solo para mostrar un archivo. */
export function noticePage(status: number, message: string): Response {
  const safe = message.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="es-CL"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>ArquiAgent</title>
<body style="font:20px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem">
<p>${safe}</p><p><a href="/planos" style="color:#1b4fbf">Volver a mis planos</a></p>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
