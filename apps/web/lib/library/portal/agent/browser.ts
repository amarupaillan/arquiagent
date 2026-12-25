/**
 * Lo único que el buscador de portales le pide a un navegador. Quien lo implemente se cambia sin tocar
 * lo demás: hoy hay uno que habla CDP y sirve para Obscura y para Chrome (`cdp.ts`).
 */
export interface PortalPage {
  /** Abre una dirección y espera a que cargue. Devuelve dónde terminó. */
  goto(url: string): Promise<string>;
  /**
   * Corre en la página una función escrita como texto (`page-scripts.ts`) y devuelve su resultado, que
   * tiene que poder pasar por JSON.
   */
  run<T>(script: string, ...args: readonly unknown[]): Promise<T>;
  cookies(): Promise<PortalCookie[]>;
}

export interface PortalBrowser {
  page(): Promise<PortalPage>;
  /** Con qué sitios puede hablar desde ahora, y corta lo que tenga abierto con los demás. null: con todos. */
  only(allows: ((host: string) => boolean) | null): void;
  close(): Promise<void>;
}

export interface PortalCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
}

/**
 * Algo falló con el navegador. Solo dice qué clase de falla fue: el mensaje de la página o del navegador
 * puede traer lo que se escribió en ella.
 */
export class BrowserError extends Error {
  readonly reason: "not_installed" | "lost" | "timeout" | "page";
  constructor(reason: BrowserError["reason"]) {
    super(reason);
    this.name = "BrowserError";
    this.reason = reason;
  }
}

/** Las cookies que el navegador mandaría a esa dirección, y ninguna otra. */
export function cookieHeader(cookies: readonly PortalCookie[], url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const sent = cookies.filter(({ domain, path, secure }) => {
    const name = domain.toLowerCase().replace(/^\./, "");
    const here = domain.startsWith(".")
      ? host === name || host.endsWith(`.${name}`)
      : host === name;
    const folder = path.endsWith("/") ? path : `${path}/`;
    const under = url.pathname === path || `${url.pathname}/`.startsWith(folder);
    return here && under && (!secure || url.protocol === "https:");
  });
  if (sent.length === 0) return null;
  const header = sent.map(({ name, value }) => `${name}=${value}`).join("; ");
  // Una cookie con salto de línea agregaría otra cabecera.
  return /[\r\n\0]/.test(header) ? null : header;
}
