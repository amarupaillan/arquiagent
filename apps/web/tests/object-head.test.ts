import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readObjectHead } from "../lib/projects/object-head";

// Servidor local que responde Range como Storage: 206 con los bytes pedidos, o 200 con el objeto entero.
const OBJECT = new Uint8Array(2000).map((_, i) => i % 251);
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    // Storage que no responde: la acción de servidor no debe quedar colgada.
    if (request.url === "/colgado") {
      return;
    }
    // Firma vencida o inválida: Storage responde 400.
    if (request.url === "/vencida") {
      response.writeHead(400, { "content-type": "application/json" });
      response.end('{"error":"InvalidSignature"}');
      return;
    }
    const range = request.headers.range;
    if (range) {
      const [, start, end] = /bytes=(\d+)-(\d+)/.exec(range)!;
      const slice = OBJECT.subarray(Number(start), Number(end) + 1);
      response.writeHead(206, { "content-length": String(slice.length) });
      response.end(Buffer.from(slice));
      return;
    }
    response.writeHead(200, { "content-length": String(OBJECT.length) });
    response.end(Buffer.from(OBJECT));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/obj`;
});

afterAll(async () => {
  // La conexión de "/colgado" sigue abierta: se corta para poder cerrar el servidor.
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("readObjectHead", () => {
  it("lee los primeros 512 bytes", async () => {
    const head = await readObjectHead(base, 512);
    expect(head).toEqual(OBJECT.subarray(0, 512));
  });

  it("devuelve menos bytes si el objeto es más corto", async () => {
    const head = await readObjectHead(`${base}?short`, 4096);
    expect(head?.length).toBeGreaterThan(0);
    expect(head).toEqual(OBJECT.subarray(0, head!.length));
  });

  it("devuelve null si el servidor responde un error HTTP (firma vencida)", async () => {
    const head = await readObjectHead(base.replace("/obj", "/vencida"));
    expect(head).toBeNull();
  });

  it("devuelve null si Storage no responde dentro del plazo", async () => {
    const started = Date.now();
    const head = await readObjectHead(base.replace("/obj", "/colgado"), 512, 200);
    expect(head).toBeNull();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("devuelve null si no hay conexión", async () => {
    const head = await readObjectHead("http://127.0.0.1:1/no-existe");
    expect(head).toBeNull();
  });
});
