/**
 * Corre dentro de la página: la pasa al mismo texto con tablas y enlaces que entrega Firecrawl, que es
 * lo que lee `readPage`. No puede usar nada de afuera: el navegador recibe solo su texto.
 */
export function pageInside(): {
  markdown: string;
  title: string;
  image: string | null;
  links: Array<{ url: string; title: string }>;
} {
  const MAX = 200_000;
  const links = new Map<string, string>();
  const clean = (text: string): string => text.replace(/\s+/g, " ").trim();
  const inline = (text: string): string => clean(text).replace(/[|[\]]/g, " ");
  let out = "";
  const walk = (node: Node): void => {
    if (out.length > MAX) return;
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent ?? "").replace(/\s+/g, " ");
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName;
    if (/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME|INPUT|TEXTAREA|SELECT)$/i.test(tag)) return;
    // Lo que no se ve no lo dice la página.
    if (
      !node.checkVisibility() &&
      !node.closest("details, [role=tabpanel], [hidden=until-found]")
    ) {
      return;
    }
    if (node instanceof HTMLAnchorElement && /^https?:/.test(node.href)) {
      const label = inline(node.innerText || node.getAttribute("aria-label") || node.title);
      if (!links.get(node.href)) links.set(node.href, label.slice(0, 200));
      out += ` [${label}](${node.href.replace(/[()\s]/g, encodeURIComponent)}) `;
      return;
    }
    if (node instanceof HTMLTableElement) {
      const rows = [...node.rows].map((row) =>
        [...row.cells].map((cell) => inline(cell.innerText)),
      );
      const [head, ...rest] = rows;
      if (head) {
        const line = (cells: string[]): string => `| ${cells.join(" | ")} |\n`;
        out += `\n\n${line(head)}${line(head.map(() => "---"))}${rest.map(line).join("")}\n`;
      }
      for (const link of node.querySelectorAll("a")) walk(link);
      return;
    }
    const level = /^H([1-6])$/.exec(tag)?.[1];
    const block = /^(?:block|flex|grid|list-item|table)/.test(getComputedStyle(node).display);
    if (block) out += "\n";
    if (level) out += `${"#".repeat(Number(level))} `;
    if (tag === "BR") out += "\n";
    for (const child of node.childNodes) walk(child);
    if (block) out += "\n";
  };
  if (document.body) walk(document.body);
  const image = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;
  return {
    markdown: out
      .replace(/[ \t]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    title: document.title,
    image: image || null,
    links: [...links].slice(0, 2000).map(([url, title]) => ({ url, title })),
  };
}
