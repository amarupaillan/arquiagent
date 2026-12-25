/** Oscuro es el de siempre. Claro se elige con un botón y se recuerda en ese equipo. */
export type Theme = "dark" | "light";

export const THEME_KEY = "arquiagent-tema";
const CHANGED = "arquiagent:tema";
const BAR: Record<Theme, string> = { dark: "#000000", light: "#ffffff" };

/** Corre antes de dibujar la página, para que no parpadee en oscuro. Sin memoria disponible, queda oscuro. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.dataset.theme="light"}catch{}`;

export const currentTheme = (): Theme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

function show(theme: Theme): void {
  if (theme === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  paintBar();
  window.dispatchEvent(new Event(CHANGED));
}

/** La barra del navegador, del mismo color que la página. */
export function paintBar(): void {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[currentTheme()]);
}

export function chooseTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Navegación privada: vale mientras la página esté abierta.
  }
  show(theme);
}

/** Avisa cuando cambia, también si se cambió en otra pestaña. */
export function onTheme(changed: () => void): () => void {
  const elsewhere = (event: StorageEvent) => {
    if (event.key === THEME_KEY) show(event.newValue === "light" ? "light" : "dark");
  };
  window.addEventListener(CHANGED, changed);
  window.addEventListener("storage", elsewhere);
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener("storage", elsewhere);
  };
}
