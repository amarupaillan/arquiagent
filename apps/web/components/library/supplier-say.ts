import type { Need, NeedType } from "../../lib/library/portal/needs";
import type { RunView } from "../../lib/library/portal/runs";
import type { AccountView } from "../../lib/library/portal/vault";
import type { TagText } from "./say";

/** Palabras de la pantalla de proveedores, aparte del dibujo para poder probarlas. */

export const isWorking = ({ state }: Pick<RunView, "state">): boolean =>
  state === "signing" || state === "reading";

export function accountTag({ connected, state }: AccountView): TagText {
  if (!connected) return { tone: "plain", text: "Sin cuenta" };
  switch (state) {
    case "ok":
      return { tone: "good", text: "Conectada" };
    case "tried":
      return { tone: "doubt", text: "Sin confirmar si entró" };
    case "rejected":
      return { tone: "bad", text: "Clave rechazada" };
    case "code":
      return { tone: "doubt", text: "Pide un código" };
    case "captcha":
      return { tone: "doubt", text: "Pide probar que no es un robot" };
    default:
      return { tone: "blue", text: "Cuenta guardada, sin probar" };
  }
}

const count = (n: number): string => (n === 1 ? "1 equipo" : `${n} equipos`);

/** Cómo va o cómo terminó. null: nunca se ha traído nada. */
export function runText(
  run: RunView,
): { tone: "plain" | "good" | "doubt" | "bad"; text: string } | null {
  const got = `Traje ${count(run.brought)}.`;
  switch (run.state) {
    case "none":
      return null;
    case "signing":
      return { tone: "plain", text: "Ingresando a su cuenta…" };
    case "reading":
      return {
        tone: "plain",
        text: `Van ${run.brought} de ${run.limit}. Páginas revisadas: ${run.opened}.`,
      };
    case "stopped":
      return { tone: "doubt", text: `Quedó detenido. ${got}` };
    case "failed":
      return { tone: "bad", text: `${WHY[run.why ?? "failed"]}${run.brought ? ` ${got}` : ""}` };
    case "limit":
      return run.brought < run.limit
        ? {
            tone: "doubt",
            text: `${got} Revisé varias páginas y no encontré más. Puede seguir, o decirme en qué página está el catálogo.`,
          }
        : { tone: "good", text: `${got} Quedan más en el sitio.` };
    case "complete":
      return run.items.length === 0
        ? {
            tone: "doubt",
            text: "No encontré equipos. Dígame en qué página está el catálogo.",
          }
        : { tone: "good", text: `${got} No quedan más páginas por revisar.` };
  }
}

const WHY: Record<NonNullable<RunView["why"]>, string> = {
  rejected:
    "El portal no aceptó el usuario o la clave. No voy a insistir, para que no bloquee la cuenta: cámbiela y pruebe de nuevo.",
  code: "El portal pide un código de verificación, y todavía no sé manejarlo.",
  captcha:
    "El portal pide probar que no es un robot, y ahí no puedo entrar. También puede pasar con una clave mala.",
  elsewhere:
    "La página de ingreso llevó a otra dirección y ahí no escribí la clave. Copie la dirección de la página donde usted la escribe.",
  no_form: "No encontré dónde escribir el usuario y la clave. Revise la página de ingreso.",
  exposed:
    "La página pone la clave a la vista en su dirección, así que no la mandé. Pruebe con otra página de ingreso.",
  unproven:
    "Mandé la clave, pero el portal no dejó claro si entré. Revísela en el sitio antes de probar otra vez.",
  signed_out: "El portal cerró la sesión a medio camino. Puede seguir donde quedó.",
  no_browser: "Falta instalar el navegador en el computador de la oficina.",
  unreadable: "No pude abrir la clave guardada. Escríbala de nuevo.",
  failed: "El sitio no contestó. Pruebe de nuevo en un rato.",
};

const NEED_NAMES: Record<NeedType, string> = {
  water_cold: "Agua fría",
  water_hot: "Agua caliente",
  drain: "Desagüe",
  gas: "Gas",
  power: "Electricidad",
  exhaust: "Extracción",
};
export const needText = ({ type, spec }: Need): string =>
  `${NEED_NAMES[type]}: ${spec ?? "la página da valores distintos"}`;

/** Hay que preguntar antes de mandar la misma clave otra vez. */
export const needsRetry = ({ state }: Pick<AccountView, "state">): boolean =>
  state === "tried" || state === "code" || state === "captcha";

/** Lo que hay que confirmar antes de traer. True lo prohíbe en sus condiciones (libreria-cuentas.md). */
export const termsText = (site: string, name: string): { note: string | null; check: string } =>
  site === "truemfg.com"
    ? {
        note: "Las condiciones de True no permiten uso comercial de su sitio sin permiso escrito.",
        check: "Techline tiene el permiso escrito de True",
      }
    : {
        note: null,
        check: `Revisé las condiciones de uso de ${name} y permiten traer sus fichas`,
      };

/** Direcciones de ingreso que ya se conocen. */
export const LOGIN_PAGES: Readonly<Record<string, string>> = {
  "rational-online.com": "https://portal.rational-online.com",
};
