import type { Luminaire } from "@arquiagent/ops-schema";

/** Como se le dicen a la persona. Iguales a `LAMP_KINDS`, sin traer la maqueta para escribir una frase. */
export const LAMP_NAMES: Readonly<Record<Luminaire["kind"], string>> = {
  panel: "Panel de cielo",
  downlight: "Foco embutido",
  linear: "Tubo LED",
  pendant: "Lámpara colgante",
};
