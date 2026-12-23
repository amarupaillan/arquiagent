import type { ServiceKind } from "@arquiagent/ops-schema";
import { type Doc, type Drawing, SERVICE_KINDS } from "@arquiagent/plan-core";

/** Las capas que tiene este plano, siempre en el mismo orden. Sin instalaciones, ninguna. */
export const layersOf = (doc: Doc): ServiceKind[] => {
  const present = new Set(Object.values(doc.services ?? {}).map((point) => point.service));
  return SERVICE_KINDS.filter((kind) => present.has(kind));
};

/** Lo apagado, salvo donde hay un cambio por aceptar: nadie acepta lo que no está viendo. */
export function hiddenNow(
  hidden: ReadonlySet<ServiceKind>,
  docs: readonly Doc[],
  changed: readonly string[],
): ReadonlySet<ServiceKind> {
  const busy = new Set(
    docs.flatMap((doc) => changed.flatMap((id) => doc.services?.[id]?.service ?? [])),
  );
  return new Set([...hidden].filter((kind) => !busy.has(kind)));
}

/** El dibujo sin las capas apagadas. Lo demás queda exactamente donde estaba. */
export const withoutLayers = (drawing: Drawing, hidden: ReadonlySet<ServiceKind>): Drawing =>
  hidden.size === 0 || drawing.services === undefined
    ? drawing
    : { ...drawing, services: drawing.services.filter((item) => !hidden.has(item.service)) };

/** Cómo se llaman esas capas en la maqueta. */
export const looksOf = (hidden: ReadonlySet<ServiceKind>): string[] =>
  [...hidden].map((kind) => `service_${kind}`);
