import { createServer, type Server } from "node:http";
import { connect, type LookupFunction, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import { publicLookup } from "../fetch-file.ts";
import { publicUrl } from "../sites.ts";

/**
 * Salida a internet del navegador. Todo pasa por aquí, también lo que un sitio redirige: solo https y
 * solo direcciones públicas, así ninguna página puede mirar la red de la oficina ni este computador.
 */
export async function openTunnel({
  lookup = publicLookup,
  allows = () => true,
}: {
  lookup?: LookupFunction;
  /** Se pregunta en cada conexión nueva, también en las que abre una redirección. */
  allows?: (host: string) => boolean;
} = {}): Promise<{ address: string; cut: () => void; close: () => void }> {
  const sockets = new Map<Socket, string>();
  const keep = (socket: Socket, host: string): void => {
    sockets.set(socket, host);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
  };
  // Sin https no se pasa.
  const server: Server = createServer((_request, response) => response.writeHead(403).end());
  server.on("connect", (request, client: Socket, head: Buffer) => {
    const [host = "", port] = (request.url ?? "").split(":");
    keep(client, host);
    if (port !== "443" || publicUrl(`https://${host}`) === null || !allows(host)) {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const out = connect({ host, port: 443, lookup });
    keep(out, host);
    out.on("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) out.write(head);
      out.pipe(client).pipe(out);
    });
    out.on("close", () => client.destroy());
    client.on("close", () => out.destroy());
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Corta lo que ya estaba abierto hacia lugares que dejaron de estar permitidos. */
    cut: () => {
      for (const [socket, host] of sockets) if (!allows(host)) socket.destroy();
    },
    close: () => {
      server.close();
      for (const socket of sockets.keys()) socket.destroy();
    },
  };
}
