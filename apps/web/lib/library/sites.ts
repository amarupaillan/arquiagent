import { isIP } from "node:net";

/** Países que registran dominios bajo un segundo nivel: `marca.com.ar`, `marca.co.uk`. */
const SECOND_LEVEL = /^(?:com?|org|net|gob|gov|edu|ind|ltd|plc|me|ac|nom|web|or|ne)\.[a-z]{2}$/;

/** Aquí cada subdominio es de otra persona: permitir uno no permite a sus vecinos. */
const SHARED_HOSTS =
  /(?:^|\.)(?:github\.io|myshopify\.com|wixsite\.com|blogspot\.com|wordpress\.com|webflow\.io|vercel\.app|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|fly\.dev|workers\.dev|squarespace\.com|weebly\.com|jimdofree\.com|godaddysites\.com|mystrikingly\.com|notion\.site|glitch\.me|repl\.co|tumblr\.com|empretienda\.com\.ar|mitiendanube\.com|jumpseller\.com|gitlab\.io|bitbucket\.io|surge\.sh|digitaloceanspaces\.com|backblazeb2\.com|r2\.dev|netlify\.app|pages\.dev|amazonaws\.com|cloudfront\.net|azureedge\.net|windows\.net|googleapis\.com|googleusercontent\.com|sharepoint\.com|dropbox\.com)$/;

/**
 * Sitios que no sirven de fuente: archivos que sube cualquiera, sin que se sepa de quién son, o redes
 * y buscadores donde no está la ficha.
 */
const NEVER =
  /(?:^|\.)(?:cgtrader|free3d|turbosquid|3dsky|grabcad|sketchfab|thingiverse|3dwarehouse\.sketchup|pinterest|facebook|instagram|youtube|tiktok|reddit|wikipedia|google|bing)\.[a-z.]+$/;

/** Dirección que se puede abrir desde el servidor: https, pública y con nombre. null: no se abre. */
export function publicUrl(raw: string, base?: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol === "http:") url.protocol = "https:";
  const host = url.hostname;
  const named =
    host.includes(".") && !/\.(?:local|localhost|internal|home|lan|arpa)\.?$/.test(host);
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") {
    return null;
  }
  if (!named || isIP(host) !== 0 || host.startsWith("[") || url.href.length > 2048) return null;
  url.hash = "";
  return url;
}

/** El sitio al que pertenece una dirección, tal como se guarda en la lista de permitidos. */
export function siteOf(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (SHARED_HOSTS.test(host)) return host;
  const parts = host.split(".");
  const last = parts.slice(-2).join(".");
  return SECOND_LEVEL.test(last) ? parts.slice(-3).join(".") : last;
}

export const isNever = (url: URL): boolean => NEVER.test(url.hostname);
