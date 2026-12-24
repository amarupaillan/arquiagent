/** Lo que un sitio pide no recorrer, en su robots.txt, para cualquier programa. */
export function readRobots(text: string | null): (url: URL) => boolean {
  if (text === null || /<html/i.test(text)) return () => true;
  const rules: Array<{ allow: boolean; path: string }> = [];
  let ours = false;
  let naming = false;
  for (const raw of text.slice(0, 200_000).split(/\r?\n/)) {
    const [, field = "", value = ""] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(raw) ?? [];
    const name = field.toLowerCase();
    if (name === "user-agent") {
      // Varias líneas seguidas comparten las mismas reglas.
      ours = (naming && ours) || value.trim() === "*";
      naming = true;
    } else if (name === "allow" || name === "disallow") {
      naming = false;
      if (ours && value.trim()) rules.push({ allow: name === "allow", path: value.trim() });
    }
  }
  return (url) => {
    const path = `${url.pathname}${url.search}`;
    let best = { allow: true, length: -1 };
    for (const { allow, path: rule } of rules) {
      const { length } = rule;
      if (matches(path, rule) && (length > best.length || (length === best.length && allow))) {
        best = { allow, length };
      }
    }
    return best.allow;
  };
}

/** `*` es cualquier cosa y `$` el final. Sin expresiones regulares: la regla la escribe otro. */
function matches(path: string, rule: string): boolean {
  const whole = rule.endsWith("$");
  const [head = "", ...rest] = (whole ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(head)) return false;
  let at = head.length;
  for (const [i, part] of rest.entries()) {
    const found =
      whole && i === rest.length - 1
        ? path.endsWith(part) && path.length - part.length >= at
          ? path.length - part.length
          : -1
        : path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !whole || at === path.length;
}
