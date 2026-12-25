import { createSocket } from "node:dgram";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cookieHeader, type PortalBrowser } from "../../../../lib/library/portal/agent/browser";
import { type BrowserSetup, launchBrowser } from "../../../../lib/library/portal/agent/cdp";
import { equipmentOn } from "../../../../lib/library/portal/agent/equipment";
import { gather, visit } from "../../../../lib/library/portal/agent/gather";
import { BROWSER_ARGS } from "../../../../lib/library/portal/browser";
import { signIn, type SignInOptions } from "../../../../lib/library/portal/agent/sign-in";
import { CODE, type FakePortal, fakePortal, type Mode, PASSWORD, USER } from "./fake-portal";

// El mismo recorrido con navegadores de verdad y un portal de mentira. Se salta el que no esté instalado:
// CHROME_BIN y OBSCURA_BIN dicen dónde están.
const CHROME = process.env.CHROME_BIN ?? "/opt/pw-browsers/chromium";
const OBSCURA = process.env.OBSCURA_BIN ?? "";
const ENGINES: BrowserSetup[] = [
  { engine: "chrome", bin: CHROME, localNetwork: true },
  { engine: "obscura", bin: OBSCURA, localNetwork: true },
];

/** Cuántos paquetes UDP le llegan a este computador desde una página que intenta sacar datos por WebRTC. */
async function udpFrom(run: (script: string) => Promise<unknown>): Promise<number> {
  const socket = createSocket("udp4");
  let packets = 0;
  socket.on("message", () => (packets += 1));
  await new Promise<void>((done) => socket.bind(0, "127.0.0.1", done));
  try {
    await run(`async function () {
      if (typeof RTCPeerConnection === 'undefined') return;
      var peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${socket.address().port}' }] });
      peer.createDataChannel('a');
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise(function (done) { setTimeout(done, 2000); });
      peer.close();
    }`);
  } finally {
    socket.close();
  }
  return packets;
}

for (const setup of ENGINES) {
  describe.skipIf(!setup.bin || !existsSync(setup.bin))(`portal con ${setup.engine}`, () => {
    let browser: PortalBrowser;
    const portals: FakePortal[] = [];
    beforeAll(async () => {
      browser = await launchBrowser(setup);
    }, 30_000);
    afterAll(async () => {
      await browser?.close();
      await Promise.all(portals.map((portal) => portal.close()));
    });

    const enter = async (
      mode: Mode,
      password = PASSWORD,
      askCode: SignInOptions["askCode"] = async () => CODE,
    ) => {
      const portal = await fakePortal(mode);
      portals.push(portal);
      const page = await browser.page();
      const login = { user: USER, password };
      const options = { askCode, settleMs: 4_000, pollMs: 100 };
      const result = await signIn(page, portal.recipe, login, portal.reach, options);
      return { result, page, portal };
    };

    for (const mode of ["plain", "two_steps", "code", "get_form", "script"] as const) {
      it.concurrent(`entra: ${mode}`, { timeout: 30_000 }, async ({ expect }) => {
        const { result, portal } = await enter(mode);
        expect(result).toBe("in");
        expect(portal.attempts()).toBe(1);
        // La clave nunca viaja en una dirección.
        expect(portal.hits.join("\n")).not.toMatch(/password|clave/);
      });
    }

    for (const mode of ["plain", "script"] as const) {
      it.concurrent(
        `con la clave mala prueba una sola vez: ${mode}`,
        { timeout: 30_000 },
        async ({ expect }) => {
          const { result, portal } = await enter(mode, "otra");
          expect(result).toBe("rejected");
          expect(portal.attempts()).toBe(1);
        },
      );
    }

    it.concurrent(
      "no escribe la clave si hay captcha, otro sitio o un formulario ajeno",
      { timeout: 60_000 },
      async ({ expect }) => {
        for (const [mode, expected] of [
          ["captcha", "captcha"],
          ["elsewhere", "moved"],
          ["redirect", "moved"],
        ] as const) {
          const { result, portal: now } = await enter(mode);
          expect(result, mode).toBe(expected);
          expect(now.attempts()).toBe(0);
          expect(now.hits.join("\n")).not.toContain("/robar");
        }
      },
    );

    it.concurrent(
      "sin el código, o con uno malo, se detiene",
      { timeout: 60_000 },
      async ({ expect }) => {
        const none = await enter("code", PASSWORD, async () => null);
        expect(none.result).toBe("code_missed");
        expect((await enter("code", PASSWORD, async () => "000000")).result).toBe("code_missed");
      },
    );

    it.concurrent(
      "junta los 3D de lo pedido sin salir, comprar ni cerrar la sesión",
      { timeout: 60_000 },
      async ({ expect }) => {
        const { page, portal } = await enter("plain");
        const { items } = await gather(page, portal.recipe, "horno combi", portal.reach, {
          restMs: 0,
        });
        expect(
          items
            .map(({ title, file, dims }) => [title, file.format, new URL(file.url).pathname, dims])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        ).toEqual([
          [
            "iCombi Classic 6-1/1 combi oven",
            "glb",
            "/files/classic.glb",
            { w: 850, d: 775, h: 804 },
          ],
          ["iCombi Pro 10-1/1 combi oven", "glb", "/get", null],
          ["iCombi Pro 20-1/1 combi oven", "glb", "/files/broken.glb", null],
          ["iCombi Pro 6-1/1 combi oven", "glb", "/files/6-11.glb", null],
        ]);
        expect(portal.hits.some((hit) => /logout|order/.test(hit))).toBe(false);
        const cookies = await page.cookies();
        expect(cookieHeader(cookies, new URL(`${portal.origin}/files/6-11.glb`))).toBe(
          "session=ok",
        );
        expect(cookieHeader(cookies, new URL("https://otro.example.com/"))).toBeNull();
        // Otra página parte sin la sesión.
        expect(await (await browser.page()).cookies()).toEqual([]);
      },
    );

    it.concurrent(
      "de la página de un equipo saca su ficha, sus fotos y su 3D, y nada de otros",
      { timeout: 60_000 },
      async ({ expect }) => {
        const { page, portal } = await enter("plain");
        const at = new URL("/products/classic", portal.origin);
        const shot = await visit(page, at, portal.reach);
        const [item, ...others] = shot ? equipmentOn(shot, portal.reach) : [];
        expect(others).toEqual([]);
        const path = (url: string): string => new URL(url).pathname;
        expect({
          dims: item?.dims,
          models: item?.models.map(({ url }) => path(url)),
          sheets: item?.sheets.map(path),
        }).toEqual({
          dims: { w: 850, d: 775, h: 804 },
          models: ["/files/classic.glb"],
          sheets: ["/docs/classic-data-sheet.pdf"],
        });
        const photos = item?.photos.map(path) ?? [];
        // Obscura no dibuja, y no sabe el tamaño de una foto: ahí decide el nombre.
        if (setup.engine === "chrome") expect(photos).toContain("/photo/front-640.svg");
        expect(photos).toContain("/photo/lazy.jpg");
        expect(photos.join()).not.toMatch(/icon|other|logo/);
      },
    );
  });
}

for (const [engine, real] of [
  ["chrome", CHROME],
  ["obscura", OBSCURA],
] as const) {
  describe.skipIf(!real || !existsSync(real))(`${engine} sale por el túnel`, () => {
    let dir = "";
    let browser: PortalBrowser;
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), "tunel-"));
      const bin = join(dir, "bin");
      // En el contenedor de pruebas el proceso es root, y así Chrome no parte con su caja de arena.
      const extra = engine === "chrome" ? "--no-sandbox" : "";
      writeFileSync(bin, `#!/bin/sh\nexec "${real}" "$@" ${extra}\n`, { mode: 0o700 });
      browser = await launchBrowser({ engine, bin });
    }, 40_000);
    afterAll(async () => {
      await browser?.close();
      rmSync(dir, { recursive: true, force: true });
    });

    it("una página no alcanza este computador ni la red de la oficina", async () => {
      const portal = await fakePortal();
      const page = await browser.page();
      await page.goto(`${portal.origin}/login`).catch(() => undefined);
      expect(portal.hits).toHaveLength(0);
      await portal.close();
    }, 40_000);

    it("una página no manda nada por UDP, que no pasa por el túnel", async () => {
      expect(await udpFrom((script) => browser.page().then((page) => page.run(script)))).toBe(0);
    }, 40_000);

    it("cerrado, nada de una página sale hacia otro sitio", async () => {
      const asked: string[] = [];
      browser.only((host) => {
        asked.push(host);
        return false;
      });
      const page = await browser.page();
      await page.goto("about:blank");
      const got = await page.run<string>(`async function () {
        new Image().src = 'https://imagen.example.com/?k=1';
        try { new WebSocket('wss://socket.example.com/'); } catch (e) {}
        var script = document.createElement('script');
        script.src = 'https://programa.example.com/a.js';
        (document.head || document.documentElement).appendChild(script);
        try { await fetch('https://pedido.example.com/?k=1', { mode: 'no-cors' }); return 'salió'; }
        catch (e) { return 'cortado'; }
      }`);
      expect(got).toBe("cortado");
      await page.goto("https://pagina.example.com/").catch(() => undefined);
      browser.only(null);
      // Todo lo que intentó pasó por el túnel, que es donde se corta.
      expect(asked).toEqual(
        expect.arrayContaining([
          "pedido.example.com",
          "pagina.example.com",
          "programa.example.com",
        ]),
      );
    }, 40_000);
  });
}

describe.skipIf(!existsSync(CHROME))("el navegador de buscar equipos", () => {
  it("tampoco manda nada por UDP", async () => {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ args: BROWSER_ARGS, executablePath: CHROME });
    try {
      const page = await browser.newPage();
      expect(await udpFrom((script) => page.evaluate(`(${script})()`))).toBe(0);
    } finally {
      await browser.close();
    }
  }, 40_000);
});

describe("cookies", () => {
  const cookie = { name: "a", value: "1", domain: ".x.com", path: "/docs", secure: true };
  it("van solo a su sitio, su carpeta y por https", () => {
    const at = (url: string) => cookieHeader([cookie], new URL(url));
    expect(at("https://files.x.com/docs/a.glb")).toBe("a=1");
    expect(at("https://x.com/docs")).toBe("a=1");
    expect(at("https://x.com/docsa")).toBeNull();
    expect(at("http://x.com/docs/a")).toBeNull();
    expect(at("https://notx.com/docs/a")).toBeNull();
    expect(
      cookieHeader([{ ...cookie, domain: "x.com" }], new URL("https://f.x.com/docs/")),
    ).toBeNull();
    expect(
      cookieHeader([{ ...cookie, value: "1\r\nX: 2" }], new URL("https://x.com/docs/")),
    ).toBeNull();
  });
});
