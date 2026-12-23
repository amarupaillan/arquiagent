import { request } from "node:http";
import type { LookupFunction } from "node:net";

import { expect, it } from "vitest";

import { openTunnel } from "../../../lib/library/portal/tunnel";

/** Lo que contesta el túnel al pedirle una conexión. "cortado": no la hizo. */
const ask = (address: string, path: string, method = "CONNECT"): Promise<number | "cortado"> =>
  new Promise((done) => {
    const { hostname, port } = new URL(address);
    const sent = request({ hostname, port, method, path });
    sent.on("connect", (response, socket) => {
      socket.destroy();
      done(response.statusCode ?? 0);
    });
    sent.on("response", (response) => {
      response.resume();
      done(response.statusCode ?? 0);
    });
    sent.on("error", () => done("cortado"));
    sent.end();
  });

it("con la clave escrita, no abre ni deja abierto nada hacia otros sitios", async () => {
  let locked = false;
  const asked: string[] = [];
  const lookup: LookupFunction = (host, _options, callback) => {
    asked.push(host);
    callback(new Error("sin red en las pruebas"), "", 0);
  };
  const allows = (host: string) => !locked || host === "portal.example.com";
  const tunnel = await openTunnel({ lookup, allows });
  try {
    await ask(tunnel.address, "otro.test:443");
    locked = true;
    tunnel.cut();
    expect(await ask(tunnel.address, "otro.test:443")).toBe(403);
    expect(await ask(tunnel.address, "portal.example.com:443")).not.toBe(403);
    expect(asked).toEqual(["otro.test", "portal.example.com"]);
  } finally {
    tunnel.close();
  }
});

it("el navegador no llega a la red de la oficina ni a este computador", async () => {
  // La misma revisión de siempre, con un nombre que apunta a una dirección privada.
  const lookup: LookupFunction = (_host, _options, callback) =>
    callback(new Error("dirección no pública"), "", 0);
  const tunnel = await openTunnel({ lookup });
  try {
    for (const path of ["127.0.0.1:443", "192.168.1.1:443", "localhost:443", "example.com:80"]) {
      expect(await ask(tunnel.address, path), path).toBe(403);
    }
    expect(await ask(tunnel.address, "engaña.example.com:443".normalize())).not.toBe(200);
    expect(await ask(tunnel.address, "http://example.com/", "GET")).toBe(403);
  } finally {
    tunnel.close();
  }
});
