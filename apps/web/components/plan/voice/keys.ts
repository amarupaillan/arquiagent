/**
 * ¿La barra espaciadora ya sirve para otra cosa donde está el foco? Escribiendo, en otro botón o en
 * un enlace, no se toca. `own`: el propio botón de hablar.
 */
export function spaceIsTaken(target: EventTarget | null, own: Element | null): boolean {
  const element = target as Partial<HTMLElement> | null;
  if (!element || typeof element.closest !== "function") return false;
  if (own && element === own) return false;
  if (element.isContentEditable) return true;
  return (
    element.closest(
      "input, textarea, select, button, a[href], summary, audio, video, [role=button], [role=dialog]",
    ) !== null
  );
}
