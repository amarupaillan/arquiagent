import type { Serve } from "./browser.ts";

/**
 * Un portal de mentira para la demostración y las pruebas, en example.com. Pide usuario `prueba` y
 * clave `prueba`. Los equipos, sus medidas y su marca son inventados.
 */
export const DEMO_PORTAL = {
  site: "example.com",
  name: "Portal de prueba",
  login: "https://portal.example.com/ingreso",
  user: "prueba",
  password: "prueba",
};

const page = (title: string, body: string): string =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

const KINDS = [
  ["abatidor", "Abatidor", 790, 820, 1290],
  ["horno-combi", "Horno combi", 850, 842, 1014],
  ["lavavajillas", "Lavavajillas", 600, 620, 830],
] as const;
const COUNT = 24;

function product(n: number): string {
  const [, name, w, d, h] = KINDS[n % KINDS.length] ?? KINDS[0];
  const model = `PB-${100 + n}`;
  const wide = w + (n % 4) * 50;
  // Uno sin medidas y uno que se contradice, como pasa en los sitios de verdad.
  const dims =
    n === 4
      ? ""
      : `<table><tr><th>Medidas</th><th>mm</th></tr><tr><td>Ancho</td><td>${wide}</td></tr><tr><td>Fondo</td><td>${d}</td></tr><tr><td>Alto</td><td>${h}</td></tr></table>${n === 5 ? `<p>Ancho: ${wide + 200} mm, Fondo: ${d} mm, Alto: ${h} mm</p>` : ""}`;
  return page(
    `${name} ${model} | Marca de prueba`,
    `<h1>${name} ${model}</h1><p>Marca: Prueba</p>${dims}
    <table><tr><th>Conexiones</th><th>Valor</th></tr><tr><td>Potencia</td><td>${3 + n} kW</td></tr>
    <tr><td>Agua fría</td><td>3/4"</td></tr><tr><td>Desagüe</td><td>50 mm</td></tr></table>
    <a href="/salir">Salir</a> <a href="/catalogo">Volver</a>`,
  );
}

export const demoPortal: Serve = ({ url, method, body, cookie }) => {
  if (url.pathname === "/robots.txt") {
    return { type: "text/plain", body: "User-agent: *\nDisallow: /privado/\n" };
  }
  const known = cookie.includes("sesion=si");
  if (url.pathname === "/ingreso" || (url.hostname.startsWith("portal.") && !known)) {
    const typed = new URLSearchParams(body);
    const good =
      typed.get("usuario") === DEMO_PORTAL.user && typed.get("clave") === DEMO_PORTAL.password;
    if ((method === "POST" && good) || (method === "GET" && known)) {
      return {
        cookie: "sesion=si",
        body: page("Bienvenida", '<h1>Bienvenida</h1><a href="/catalogo">Catálogo</a>'),
      };
    }
    return {
      body: page(
        "Ingreso",
        `<h1>Ingreso</h1>${method === "POST" ? "<p>Usuario o clave incorrectos</p>" : ""}
        <form method="post" action="/ingreso"><input name="usuario" type="text"><input name="clave" type="password"><button>Entrar</button></form>`,
      ),
    };
  }
  const n = /^\/productos\/[a-z-]+-(\d+)$/.exec(url.pathname)?.[1];
  if (n !== undefined && Number(n) < COUNT) return { body: product(Number(n)) };
  if (url.pathname === "/" || url.pathname === "/catalogo") {
    const links = Array.from({ length: COUNT }, (_, i) => {
      const [slug, name] = KINDS[i % KINDS.length] ?? KINDS[0];
      return `<li><a href="/productos/${slug}-${i}">${name} PB-${100 + i}</a></li>`;
    });
    return {
      body: page(
        "Catálogo",
        `<h1>Catálogo</h1><ul>${links.join("")}</ul><a href="/privado/costos">Costos</a>`,
      ),
    };
  }
  return { status: 404, body: page("No está", "<h1>No está</h1>") };
};
