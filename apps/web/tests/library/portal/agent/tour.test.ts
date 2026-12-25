import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../../../lib/auth/session";
import { demoClient } from "../../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../../../lib/demo/store";
import { filesFor } from "../../../../lib/library/intake/keep";
import { accountsOf } from "../../../../lib/library/portal/accounts";
import { demoTour } from "../../../../lib/library/portal/agent/demo";
import { equipmentOn } from "../../../../lib/library/portal/agent/equipment";
import { GOAL } from "../../../../lib/library/goal";
import { fileOf, gather, linkUse } from "../../../../lib/library/portal/agent/gather";
import { COUNT_LINKS, type Snapshot } from "../../../../lib/library/portal/agent/page-scripts";
import {
  haltRun,
  runOf,
  startTour,
  type TourDeps,
} from "../../../../lib/library/portal/agent/runs";
import { readTour } from "../../../../lib/library/portal/agent/tour-store";
import type { Vault } from "../../../../lib/library/portal/vault";
import { listProducts } from "../../../../lib/library/store";
import type { Db } from "../../../../lib/plans/store";
import { zipOf } from "../../intake/zip";
import { AT, reach } from "./tour-page";
import { GLB } from "./fake-portal";

const SITE = "example.com";
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const permission = "Ana Soto, por correo, 5 de enero";
let dir: string;
let db: Db;
let vault: Vault;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "recorrido-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const name of ["visits", "runs"]) {
    (globalThis as Record<symbol, Map<string, unknown>>)[
      Symbol.for(`arquiagent.portal-${name}`)
    ]?.clear();
  }
  db = demoClient() as Db;
  vault = accountsOf(db, member);
  await db
    .from("source_allowlist")
    .insert({ org_id: member.orgId, domain: SITE, purpose: "catalog" });
  const login = `${AT}/ingreso`;
  await vault.connect(member.orgId, SITE, { user: "prueba", password: "prueba", login });
  await vault.note(member.orgId, SITE, { terms: true, permission });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const HOME = [
  { href: `${AT}/productos/hornos`, text: "Hornos", near: "" },
  { href: `${AT}/productos/frio`, text: "Refrigeradores", near: "" },
];
const go = async (deps: TourDeps) => {
  const supplier = { site: SITE, name: "Portal de prueba" };
  startTour({ db, member, supplier, vault }, await readTour(member, SITE), permission, deps);
};
const over = async () => {
  await vi.waitFor(
    () => expect(["done", "stopped", "failed"]).toContain(runOf(member, SITE)?.step),
    { timeout: 10_000 },
  );
  return runOf(member, SITE);
};
const own = async () => (await listProducts(db, member)).filter(({ generic }) => !generic);

describe("recorrer un portal entero", () => {
  it("guarda cada equipo con ficha, fotos y el mejor 3D, y dice qué queda a mano", async () => {
    const hits: string[] = [];
    await go(demoTour({ restMs: 0, hits }));
    expect(await over()).toMatchObject({ step: "done", more: false, problem: null });

    const products = await own();
    expect(products.map(({ model }) => model).sort()).toEqual([
      "PB-100",
      "PB-200",
      "PB-300",
      "PB-400",
    ]);
    const oven = products.find(({ model }) => model === "PB-100");
    expect(oven).toMatchObject({
      brand: "Prueba",
      tag: "certified",
      confirmed: false,
      dims: { w: 850, d: 842, h: 1014 },
      model3d: { format: "glb", ready: true },
    });
    expect(oven?.facts).toMatchObject([{ type: "power" }, { type: "drain" }]);
    const files = await filesFor(db, member, oven?.id ?? "");
    expect(files.map(({ kind, file }) => [kind, file]).sort()).toEqual([
      ["datasheet", "pb-100-ficha-tecnica.pdf"],
      ["model", "pb-100.glb"],
      ["photo", "pb-100-frente.jpg"],
      ["photo", "pb-100-placa.jpg"],
    ]);
    expect(files.every((file) => file.permission === permission)).toBe(true);
    // Con el GLB basta: no se baja el Revit ni el DWG, ni el manual.
    expect(hits).not.toContain("/cad/pb-100.rfa");
    expect(hits).not.toContain("/docs/pb-100-manual.pdf");
    // No hace pedidos, no cierra la sesión, no sale del portal ni entra donde el sitio pide que no.
    expect(hits.join(" ")).not.toMatch(/salir|pedido|privado|horno-9/);

    const { problems } = (await readTour(member, SITE))!;
    expect(problems.map(({ title }) => title)).toEqual([
      "Horno combi PB-200",
      "Abatidor PB-400 (STEP)",
    ]);
  });

  it("se detiene, y al seguir no repite páginas ni descargas", async () => {
    const hits: string[] = [];
    const halt = (path: string) => {
      if (path === "/productos/horno-pb-200") haltRun(member, SITE);
      return undefined;
    };
    await go(demoTour({ restMs: 0, hits, onOpen: halt }));
    expect(await over()).toMatchObject({ step: "stopped" });
    const before = await own();
    expect(before.length).toBeLessThan(4);
    expect((await readTour(member, SITE))!.queue.length).toBeGreaterThan(0);

    await go(demoTour({ restMs: 0, hits }));
    expect(await over()).toMatchObject({ step: "done", more: false });
    expect(await own()).toHaveLength(4);
    const files = hits.filter((path) => /^\/(?:cad|docs|fotos)/.test(path));
    expect(files).toEqual([...new Set(files)]);
    // A lo más se abre de nuevo la página en que se cortó.
    const pages = hits.filter((path) => path.startsWith("/productos/horno-pb"));
    expect(pages.filter((path) => path === "/productos/horno-pb-100")).toHaveLength(1);
  });

  it("para por tope de páginas y sigue después", async () => {
    await go({ ...demoTour(), limits: { restMs: 0, maxPages: 2 } });
    expect(await over()).toMatchObject({ step: "done", more: true });
    await go(demoTour({ restMs: 0 }));
    expect(await over()).toMatchObject({ step: "done", more: false });
    expect(await own()).toHaveLength(4);
  });

  it.each([
    ["pide un captcha", { captcha: true }, "CAPTCHA"],
    ["cierra la sesión", { password: true }, "SIGNED_OUT"],
    ["frena al programa", { title: "429 Too Many Requests" }, "REFUSED"],
  ])("si el portal %s, para, la anota y al seguir no la abre de nuevo", async (_, change, code) => {
    const hits: string[] = [];
    const onOpen = (path: string) => (path === "/productos/frio" ? change : undefined);
    await go(demoTour({ restMs: 0, hits, onOpen }));
    expect(await over()).toMatchObject({ step: "failed", problem: { code } });
    expect(hits.at(-1)).toBe("/productos/frio");
    const { queue, problems } = (await readTour(member, SITE))!;
    expect(queue.some(({ url }) => url.endsWith("/productos/frio"))).toBe(false);
    expect(problems).toMatchObject([{ url: `${AT}/productos/frio` }]);

    // El portal sigue igual: la visita que viene termina con lo demás, sin tocar esa página.
    hits.length = 0;
    await go(demoTour({ restMs: 0, hits, onOpen }));
    expect(await over()).toMatchObject({ step: "done", more: false });
    expect(hits).not.toContain("/productos/frio");
    expect(await own()).toHaveLength(2);
  });

  it("si una página muestra la clave, no guarda nada de ella y sigue con las demás", async () => {
    const password = "Clave-9%x";
    const login = `${AT}/ingreso`;
    await vault.connect(member.orgId, SITE, { user: "prueba", password, login });
    const onOpen = (path: string) =>
      path === "/productos/horno-pb-100" ? { title: `Horno PB-100 ${password}` } : undefined;
    await go(demoTour({ restMs: 0, onOpen, password }));
    expect(await over()).toMatchObject({ step: "failed", problem: { code: "LEAK" } });
    expect((await own()).map(({ model }) => model)).not.toContain("PB-100");
    expect(JSON.stringify(demoStore().read())).not.toContain(password);

    await go(demoTour({ restMs: 0, onOpen, password }));
    expect(await over()).toMatchObject({ step: "done", more: false });
    expect((await own()).map(({ model }) => model).sort()).toEqual(["PB-200", "PB-300", "PB-400"]);
  });

  it("solo abre lo que parece catálogo: ningún botón que haga algo con la cuenta", async () => {
    const texts = [
      "Aceptar condiciones",
      "Desactivar usuario",
      "Enviar solicitud",
      "Reset key",
      "Agregar a favoritos",
      "Desconectar",
      "Log off",
      "Cambiar clave",
      "Nueva contraseña",
      "Dar de baja",
      "Continuar",
      "De acuerdo",
      "Autorizar",
      "Firmar",
      "Pagar",
      "Guardar",
      "Reservar",
      "Reservar horno PB-100",
      "Validar",
      "Finalizar",
      "OK",
      "Upgrade",
      "Start trial",
      "Next step",
      "Continue to the payment",
      "Renew the Pro plan",
      "Mi equipo de trabajo: invitar",
    ];
    // Uno por un camino cualquiera y otro dentro del catálogo, donde la dirección parece un equipo.
    const links = texts.flatMap((text, at) =>
      [`/accion/${at}`, `/productos/horno-pb-100/${at}`].map((path) => ({
        href: `${AT}${path}`,
        text,
        near: `Horno combi PB-100 ${text}`,
      })),
    );
    const hits: string[] = [];
    const onOpen = (path: string) =>
      path === "/inicio" ? { links: [...links, ...HOME] } : undefined;
    await go(demoTour({ restMs: 0, hits, onOpen }));
    expect(await over()).toMatchObject({ step: "done", more: false });
    expect(hits.filter((path) => /\/\d+$/.test(path))).toEqual([]);
    // Lo saltado se cuenta, una vez cada uno. Con dirección de equipo, también las salidas y la clave.
    const { problems } = (await readTour(member, SITE))!;
    const said = problems.map(({ title }) => title);
    expect(said.filter((title) => title.startsWith("«")).sort()).toEqual(
      texts.map((text) => `«${text}»`).sort(),
    );
    expect(await own()).toHaveLength(4);
  });

  it("si los archivos dejan de bajar, para", async () => {
    await go({ ...demoTour({ restMs: 0 }), download: async () => null });
    expect(await over()).toMatchObject({ step: "failed", problem: { code: "REFUSED" } });
  });

  it("abre un ZIP del portal y se queda con el 3D que sirve", async () => {
    const zip = zipOf([
      { path: "a/equipo.rfa", data: Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) },
      { path: "a/equipo.glb", data: Buffer.from(GLB) },
    ]);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const base = demoTour({ restMs: 0 });
    await go({
      ...base,
      download: async (url, page) =>
        url.endsWith(".rfa") ? bytes : ((await base.download?.(url, page)) ?? null),
    });
    await over();
    const oven = (await own()).find(({ model }) => model === "PB-200");
    expect(oven?.model3d).toMatchObject({ format: "glb", ready: true });
  });

  it("lo que anota no lleva la clave, y es de una sola persona", async () => {
    await go(demoTour({ restMs: 0 }));
    await over();
    const folder = join(dir, "suppliers", member.orgId.toLowerCase());
    const [file, ...others] = readdirSync(folder).filter((name) => name.endsWith(".tour.json"));
    expect(others).toEqual([]);
    expect(file).toContain(member.userId);
    expect(readFileSync(join(folder, file!), "utf8")).not.toMatch(/"password"|clave/);
    expect(await readTour({ ...member, userId: DEMO_ORG.id }, SITE)).toBeNull();
  });

  it("completa al que ya estaba con su ficha en vez de hacer otro", async () => {
    await db.from("catalog_item").insert({
      org_id: member.orgId,
      name: "Horno del catálogo",
      category: "horno",
      brand: "Prueba",
      model: "PB-100",
      source_key: "sheet:prueba-pb-100",
      dims_mm: { w: 1, d: 2, h: 3 },
    });
    await go(demoTour({ restMs: 0 }));
    await over();
    expect(await own()).toHaveLength(4);
    const oven = (await own()).find(({ name }) => name === "Horno del catálogo");
    expect(oven).toMatchObject({ dims: { w: 1, d: 2, h: 3 }, model3d: { ready: true } });
    expect(demoStore().read().asset.length).toBeGreaterThan(3);
  });
});

it("los nombres de equipos de verdad se abren, aunque suenen a orden", () => {
  const use = (text: string, path = "/x/1") => linkUse({ text }, new URL(`${AT}${path}`));
  for (const name of [
    "Lavafondos 2 compartimentos",
    "Refrigerador 3 compartimientos",
    "2-Compartment Sink",
    "Rational iCombi Pro Connect",
    "Transfer trolley",
    "Shared table",
    "Contact grill",
    "Basket dishwasher",
    "iCombi Pro",
    "Cocción",
    "Bar refrigerator",
  ]) {
    expect(use(name, "/productos/x"), name).toBe("open");
  }
  // Los 120 más usados, por su tipo y por su modelo.
  const missed = GOAL.flatMap(({ type, brand, model }) =>
    [type, `${brand} ${model}`, `${type} ${model}`].filter(
      (name) => use(name, "/productos/x") !== "open",
    ),
  );
  expect(missed.join(" | ")).toBe("");
  expect(use("", "/productos/horno-hx-10")).toBe("open");
  expect(use("Ver detalles", "/productos/horno-hx-10")).toBe("open");
  expect(use("Siguiente", "/productos/hornos?page=2")).toBe("open");
  expect(use("Siguiente", "/productos/hornos/paso")).toBe("skip");
  expect(use("Cerrar sesión", "/salir")).toBe("quiet");

  const sink = { text: "Download Revit 3D 2-Compartment Sink", near: "" };
  const file = new URL(`${AT}/download?id=3`);
  expect(fileOf({ ...sink, href: file.href }, file)).toBe("rfa");
});

it("un enlace que manda hacer algo no se abre, lo diga su texto o su dirección", () => {
  const use = (text: string, path: string) => linkUse({ text }, new URL(`${AT}${path}`), true);
  const verbs =
    "edit register update connect follow like share transfer pay save sign reserve start upgrade " +
    "delete editar registrar actualizar conectar seguir compartir transferir pagar guardar firmar " +
    "reservar iniciar borrar eliminar apagar stop restart off";
  for (const verb of verbs.split(" ")) {
    for (const text of ["", "Ver más", "Horno HX-10", "iCombi Pro"]) {
      for (const path of [
        `/productos/horno-hx-10/${verb}`,
        `/productos/horno-hx-10/${verb}/`,
        `/productos/${verb}/horno-hx-10`,
        `/productos/horno-hx-10/${verb}.aspx`,
        `/productos/horno-hx-10?action=${verb}`,
        `/productos/horno-hx-10#/${verb}`,
        `/productos/horno-hx-10/${verb.toUpperCase()}`,
      ]) {
        expect(use(text, path), `${text} ${path}`).not.toBe("open");
      }
    }
  }
  for (const path of [
    "turn-off",
    "turnOff",
    "start-cleaning",
    "updateProfile",
    "x;action=save",
    "deleteItem/3",
    "doUpdate",
    "horno?register=1",
    "horno%252Fdelete",
    "setTemperature",
  ]) {
    expect(use("Horno HX-10", `/productos/${path}`), path).toBe("skip");
  }
  for (const text of [
    "iCombi Pro: update",
    "iCombi Pro: register",
    "iCombi Pro - update",
    "iCombi Pro update",
    "iCombi Pro (connect)",
    "Turn off oven",
    "Restart oven",
    "Stop oven",
    "Start oven",
    "Unlock oven",
    "Open oven door: open door",
    "Horno HX-10: apagar",
    "Horno HX-10 apagar",
    "Apaga el horno HX-10",
    "Paga la factura 10234",
    "Horno löschen",
    "Horno HX-10: Ausschalten",
    "Elimina el horno HX-10",
    "Borra horno HX-10",
    "Inicia limpieza del horno",
    "Cambia el programa del horno",
    "Set oven to 180",
    "Install update on oven",
  ]) {
    expect(use(text, "/productos/horno-hx-10"), text).toBe("skip");
    const file = new URL(`${AT}/download?id=3`);
    const link = { href: file.href, near: "Revit 3D", text: `${text} Download Revit 3D` };
    if (!/^iCombi/.test(text)) expect(fileOf(link, file), text).toBe(null);
  }
  // Un tramo que solo contiene el verbo es un nombre.
  for (const path of [
    "/productos/icombi-pro-connect",
    "/productos/transfer-trolley",
    "/productos/set-de-bandejas",
    "/productos/hornos?start=20",
    "/productos/bar/horno-hx-10",
  ]) {
    expect(use("Horno HX-10", path), path).toBe("open");
  }
});

it("buscando un equipo, tampoco toca los botones que están a su lado", async () => {
  const near = "Horno combi HX-10 Desactivar Enviar solicitud ★ Ver más";
  const link = (path: string, text: string) => ({ href: `${AT}${path}`, text, near });
  const opened: string[] = [];
  const shot: Snapshot = {
    href: `${AT}/inicio`,
    title: "Mis equipos",
    image: null,
    markdown: "",
    links: [
      link("/accion/1", "Enviar solicitud"),
      link("/accion/2", "Siguiente paso"),
      link("/accion/3", ""),
      link("/pide?id=4", "Solicitar descarga Revit 3D"),
      link("/x/5", "Ver más"),
    ],
  };
  const page = {
    goto: (url: string) => Promise.resolve((opened.push(new URL(url).pathname), url)),
    cookies: () => Promise.resolve([]),
    run: <T>(script: string) =>
      Promise.resolve((script === COUNT_LINKS ? shot.links.length : shot) as T),
  };
  const recipe = { brand: "X", login: `${AT}/`, origins: [AT], start: [`${AT}/inicio`] };
  const { items } = await gather(page, recipe, "Horno combi HX-10", reach, { restMs: 0 });
  expect(opened).toEqual(["/inicio", "/x/5"]);
  expect(items).toEqual([]);
});

describe("qué equipos hay en una página", () => {
  const shot = (over: Partial<Snapshot>): Snapshot => ({
    href: `${AT}/x`,
    title: "Descargas",
    image: null,
    markdown: "",
    links: [],
    ...over,
  });
  const link = (path: string, text: string, near = text) => ({ href: `${AT}${path}`, text, near });

  it("una lista: cada fila con sus formatos, del que mejor se abre al que menos", () => {
    const row = (model: string) => [
      link(`/${model}.rfa`, "Revit", `Horno ${model} Revit STEP`),
      link(`/${model}.step`, "STEP", `Horno ${model} Revit STEP`),
    ];
    const found = equipmentOn(shot({ links: [...row("HX-10"), ...row("HX-20")] }), reach);
    expect(found.map(({ model, models }) => [model, models.map(({ format }) => format)])).toEqual([
      ["HX-10", ["step", "rfa"]],
      ["HX-20", ["step", "rfa"]],
    ]);
    expect(new Set(found.map(({ part }) => part)).size).toBe(2);
  });
  it("una portada, una lista de fichas o un archivo sin nombre no son un equipo", () => {
    expect(equipmentOn(shot({ images: [`${AT}/portada.jpg`] }), reach)).toEqual([]);
    expect(equipmentOn(shot({ links: [link("/a.glb", "Download GLB 3D", "")] }), reach)).toEqual(
      [],
    );
  });
});
