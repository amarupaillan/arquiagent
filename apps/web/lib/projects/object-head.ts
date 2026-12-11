// Lee los primeros bytes de un objeto de Storage por URL firmada, desde el servidor.
// Sirve para comprobar la firma del contenido (D35) sin descargar el archivo completo.
// Solo lo llama una acción de servidor (saveBackground).

export const HEAD_BYTES = 512;

export async function readObjectHead(
  url: string,
  bytes: number = HEAD_BYTES,
): Promise<Uint8Array | null> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Range: `bytes=0-${bytes - 1}` },
      cache: "no-store",
    });
  } catch {
    return null;
  }
  if (!response.ok || response.body === null) return null;

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < bytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  const head = new Uint8Array(Math.min(total, bytes));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.length, head.length - offset);
    head.set(chunk.subarray(0, take), offset);
    offset += take;
    if (offset >= head.length) break;
  }
  return head;
}
