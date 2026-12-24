/**
 * Dónde puede asomarse una clave. Una como "prueba" también es una palabra de cualquier página: esa
 * se busca solo como valor completo de una dirección, o se perderían equipos de verdad.
 */
const isDistinct = (password: string): boolean =>
  password.length >= 6 && /[^a-záéíóúñü]/i.test(password);

const forms = (password: string): string[] => {
  const encoded = encodeURIComponent(password);
  return [
    ...new Set([
      password,
      encoded,
      encoded.replaceAll("%20", "+"),
      new URLSearchParams([["", password]]).toString().slice(1),
      JSON.stringify(password).slice(1, -1),
    ]),
  ];
};

export const textCarries = (text: string, password: string): boolean =>
  isDistinct(password) && forms(password).some((form) => text.includes(form));

/** Lo de antes del primer "/" no se mira: es el sitio, y no lo escribe la persona. */
export function urlCarries(url: URL, password: string): boolean {
  if ([...url.searchParams].flat().includes(password)) return true;
  const rest = url.href.slice(url.origin.length);
  const plain = (text: string): string => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  return [rest, plain(rest), plain(rest.replaceAll("+", " "))].some((text) =>
    textCarries(text, password),
  );
}

/** El texto de una página, sin la clave ni los enlaces que la traen. */
export function scrub(text: string, password: string): string {
  const links = text.replace(/https?:\/\/[^\s)>\]"]+/g, (link) => {
    const url = URL.canParse(link) ? new URL(link) : null;
    return url && urlCarries(url, password) ? "" : link;
  });
  return isDistinct(password)
    ? forms(password).reduce((rest, form) => rest.replaceAll(form, "•••"), links)
    : links;
}
