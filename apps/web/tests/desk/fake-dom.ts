import { vi } from "vitest";

/**
 * Lo mínimo del navegador para que React monte la mesa sin jsdom. No hay eventos ni medidas: las
 * pruebas llaman directo a lo que la mesa le pasa a cada pieza de la pantalla.
 */
class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  style: Record<string, unknown> = { setProperty() {}, removeProperty() {} };
  attributes: Record<string, string> = {};
  textContent = "";
  namespaceURI = "http://www.w3.org/1999/xhtml";
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    readonly ownerDocument: unknown,
  ) {}
  get tagName(): string {
    return this.nodeName;
  }
  /** Las de una lista desplegable. */
  get options(): FakeNode[] {
    return this.childNodes.filter((node) => node.tagName === "OPTION");
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  appendChild(node: FakeNode): FakeNode {
    node.parentNode?.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  insertBefore(node: FakeNode, before: FakeNode): FakeNode {
    node.parentNode?.removeChild(node);
    node.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(before), 0, node);
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes = this.childNodes.filter((child) => child !== node);
    node.parentNode = null;
    return node;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  removeAttribute(name: string): void {
    delete this.attributes[name];
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  contains(): boolean {
    return false;
  }
}

/** Pone un `window` y un `document` de mentira y entrega dónde montar. */
export function fakeDom(): Element {
  const keys = new Set<(event: unknown) => void>();
  const page: Record<string, unknown> = {
    nodeType: 9,
    nodeName: "#document",
    visibilityState: "visible",
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
  };
  page.createElement = (name: string) => new FakeNode(1, name.toUpperCase(), page);
  page.createElementNS = (_: string, name: string) => new FakeNode(1, name, page);
  page.createTextNode = (text: string) => {
    const node = new FakeNode(3, "#text", page);
    node.textContent = text;
    return node;
  };
  page.documentElement = new FakeNode(1, "HTML", page);
  const view: Record<string, unknown> = {
    document: page,
    history: { replaceState() {} },
    HTMLIFrameElement: class {},
    getSelection: () => null,
    location: { pathname: "/planos/p", search: "" },
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener: (name: string, listen: (event: unknown) => void) => {
      if (name === "keydown") keys.add(listen);
    },
    removeEventListener: (name: string, listen: (event: unknown) => void) => {
      if (name === "keydown") keys.delete(listen);
    },
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
    clearInterval: (id: number) => clearInterval(id),
    /** Aprieta una tecla, como si llegara del teclado. */
    press: (key: string) => {
      const event = { key, target: null, defaultPrevented: false, preventDefault() {} };
      for (const listen of [...keys]) listen(event);
    },
  };
  page.defaultView = view;
  vi.stubGlobal("window", view);
  // `next/link` busca aquí si puede precargar. Sin IntersectionObserver, lo deja para cuando haya tiempo.
  vi.stubGlobal("self", view);
  vi.stubGlobal("document", page);
  vi.stubGlobal("Element", FakeNode);
  vi.stubGlobal("navigator", { onLine: true, userAgent: "" });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return new FakeNode(1, "DIV", page) as unknown as Element;
}
