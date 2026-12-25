import "server-only";

import { writeGlb } from "@arquiagent/scene-core/glb";

import { DEMO_PORTAL } from "../demo";
import type { PortalBrowser } from "./browser";
import {
  COUNT_LINKS,
  FILL_LOGIN,
  LOOK,
  type Look,
  type PageLink,
  SNAPSHOT,
  type Snapshot,
} from "./page-scripts";
import type { TourDeps } from "./runs";

/**
 * Un portal inventado, en memoria, para la demostración y las pruebas del recorrido: no hay navegador ni
 * red. Entra con usuario y clave `prueba`. Trae de todo: un equipo completo, uno que solo tiene Revit,
 * uno sin 3D, un archivo dañado y una página que el sitio pide no recorrer.
 */
const AT = "https://portal.example.com";
const link = (path: string, text: string, near = text): PageLink => ({
  href: `${AT}${path}`,
  text,
  near,
});
const page = (path: string, title: string, over: Partial<Snapshot> = {}): Snapshot => ({
  href: `${AT}${path}`,
  title,
  image: null,
  images: [],
  markdown: `# ${title}`,
  links: [],
  ...over,
});
const table = (w: number, d: number, h: number): string =>
  `| Medidas | mm |\n| --- | --- |\n| Ancho | ${w} mm |\n| Fondo | ${d} mm |\n| Alto | ${h} mm |\n| Potencia | 9 kW |\n| Desagüe | 50 mm |`;

const PAGES = [
  page("/inicio", "Portal de prueba", {
    links: [
      link("/productos/hornos", "Hornos"),
      link("/productos/frio", "Refrigeradores"),
      link("/salir", "Cerrar sesión"),
      link("/pedido/nuevo", "Hacer un pedido"),
      link("/privado/productos/costos", "Costos de hornos"),
      { href: "https://otro.example.org/productos/horno-9", text: "Horno 9", near: "" },
    ],
  }),
  page("/productos/hornos", "Hornos", {
    links: [
      link("/productos/horno-pb-100", "Horno combi PB-100"),
      link("/productos/horno-pb-200", "Horno combi PB-200"),
    ],
  }),
  page("/productos/frio", "Refrigeradores", {
    links: [
      link("/productos/refrigerador-pb-300", "Refrigerador PB-300"),
      link("/productos/abatidor-pb-400", "Abatidor PB-400"),
    ],
  }),
  page("/productos/horno-pb-100", "Horno combi PB-100", {
    markdown: `# Horno combi PB-100\n${table(850, 842, 1014)}`,
    images: [`${AT}/fotos/pb-100-frente.jpg`, `${AT}/fotos/pb-100-placa.jpg`],
    links: [
      link("/cad/pb-100.rfa", "Descargar Revit 3D"),
      link("/cad/pb-100.dwg", "Descargar DWG 3D"),
      link("/cad/pb-100.glb", "Descargar GLB 3D"),
      link("/docs/pb-100-ficha-tecnica.pdf", "Ficha técnica PDF"),
      link("/docs/pb-100-manual.pdf", "Manual de instalación PDF"),
    ],
  }),
  page("/productos/horno-pb-200", "Horno combi PB-200", {
    markdown: `# Horno combi PB-200\n${table(1072, 1042, 1014)}`,
    links: [link("/cad/pb-200.rfa", "Descargar Revit 3D")],
  }),
  page("/productos/refrigerador-pb-300", "Refrigerador PB-300", {
    markdown: `# Refrigerador PB-300\n${table(1370, 750, 1990)}`,
    images: [`${AT}/fotos/pb-300.jpg`],
    links: [link("/docs/pb-300-ficha-tecnica.pdf", "Ficha técnica PDF")],
  }),
  page("/productos/abatidor-pb-400", "Abatidor PB-400", {
    markdown: `# Abatidor PB-400\n${table(790, 820, 1290)}`,
    links: [link("/cad/pb-400.step", "Descargar STEP 3D")],
  }),
];

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
/** Una caja de un metro por lado. */
const glb = (): Uint8Array =>
  new Uint8Array(
    writeGlb({
      json: {
        asset: { version: "2.0" },
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [
          { componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1] } as never,
        ],
      },
      bin: new Uint8Array(4),
    }),
  );
/** Un punto gris: la foto más chica que existe. */
const PHOTO =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mOorq7+DwAFgQJ/nTqkZwAAAABJRU5ErkJggg==";
function fileAt(path: string): Uint8Array | null {
  if (path === "/cad/pb-400.step") return text("<html>No disponible</html>");
  if (path.endsWith(".glb")) return glb();
  if (path.endsWith(".rfa")) return Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 1);
  if (path.endsWith(".dwg")) return text("AC1032 prueba");
  if (path.endsWith(".pdf")) return text(`%PDF-1.4 ${path}`);
  // Cada foto es distinta: el nombre va después del final de la imagen.
  if (path.endsWith(".jpg")) return Buffer.concat([Buffer.from(PHOTO, "base64"), text(path)]);
  return null;
}

/** Las piezas de mentira del recorrido. `hits`: lo que se abrió y se bajó, en orden. */
export function demoTour({
  restMs = 1_200,
  hits = [],
  onOpen = () => undefined,
  password = DEMO_PORTAL.password,
}: {
  restMs?: number;
  hits?: string[];
  /** Para cambiar lo que contesta una página en las pruebas. */
  onOpen?: (path: string) => Partial<Look & Pick<Snapshot, "title" | "links">> | undefined;
  password?: string;
} = {}): TourDeps {
  let here = "/ingreso";
  let inside = false;
  const change = (): ReturnType<typeof onOpen> => (inside ? onOpen(here) : undefined);
  const answer = (script: string, args: readonly unknown[]): unknown => {
    const shot = PAGES.find(({ href }) => href === `${AT}${here}`) ?? page(here, "No está");
    switch (script) {
      case LOOK:
        return {
          href: `${AT}${here}`,
          ready: true,
          sent: false,
          user: !inside,
          password: !inside,
          code: false,
          captcha: false,
          ...change(),
        };
      case FILL_LOGIN:
        inside = args[1] === DEMO_PORTAL.user && args[2] === password;
        if (inside) here = "/inicio";
        return "sent";
      case COUNT_LINKS:
        return Math.max(1, shot.links.length);
      case SNAPSHOT:
        return { ...shot, ...change() };
      default:
        throw new Error("la demostración no sabe contestar eso");
    }
  };
  const browser: PortalBrowser = {
    close: () => Promise.resolve(),
    only: () => undefined,
    page: () =>
      Promise.resolve({
        goto: (url) => {
          if (url !== "about:blank") {
            here = new URL(url).pathname;
            if (inside) hits.push(here);
          }
          return Promise.resolve(url);
        },
        cookies: () => Promise.resolve([]),
        run: <T>(script: string, ...args: readonly unknown[]) =>
          Promise.resolve(answer(script, args) as T),
      }),
  };
  return {
    launch: () => Promise.resolve(browser),
    recipe: {
      brand: "Prueba",
      login: `${AT}/ingreso`,
      origins: [AT],
      start: [`${AT}/inicio`],
    },
    signIn: { settleMs: 600, pollMs: 20 },
    robots: () => Promise.resolve("User-agent: *\nDisallow: /privado/\n"),
    download: (url) => {
      const { pathname } = new URL(url);
      hits.push(pathname);
      return Promise.resolve(fileAt(pathname));
    },
    limits: { restMs },
  };
}
