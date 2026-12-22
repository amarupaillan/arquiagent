import type { PlanDoc } from "@arquiagent/plan-contract";
import type { Models } from "@arquiagent/scene-view";
import { useEffect, useState } from "react";

import type { Product } from "../../lib/library/types";

const NONE: Models = new Map();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo que acepta `GET /libreria?ids=`. */
const MOST = 100;
/** Lo que se espera a la librería. */
const WAIT_MS = 10_000;

/** Productos de la librería que hay en estos planos. Lo genérico no tiene archivo. */
export const productsIn = (plans: ReadonlyArray<PlanDoc | null>): string[] =>
  [
    ...new Set(
      plans.flatMap((plan) =>
        Object.values(plan?.equipment ?? {}).flatMap(({ catalog_id }) =>
          catalog_id !== undefined && UUID.test(catalog_id) ? [catalog_id] : [],
        ),
      ),
    ),
  ]
    .sort()
    .slice(0, MOST);

/** Los archivos que la maqueta puede mostrar, por producto. */
export const modelsOf = (products: readonly Product[]): Models =>
  new Map(
    products.flatMap(({ id, model3d }) =>
      model3d?.ready && model3d.bounds
        ? [[id, { url: model3d.url, bounds: model3d.bounds }] as const]
        : [],
    ),
  );

/**
 * Los 3D de lo que está en el plano. null: todavía no se sabe cuáles hay. Si la librería no contesta no se avisa: las piezas se ven igual,
 * con la forma dibujada y sus medidas.
 */
export function useModels(plan: PlanDoc, proposal: PlanDoc | null): Models | null {
  const [found, setFound] = useState({ ids: "", models: NONE });
  const ids = productsIn([plan, proposal]).join(",");
  useEffect(() => {
    if (ids === "") return;
    const stop = new AbortController();
    let gone = false;
    const wait = setTimeout(() => stop.abort(), WAIT_MS);
    fetch(`/api/libreria?ids=${ids}`, { signal: stop.signal })
      .then(async (reply) => {
        if (!reply.ok) return NONE;
        const { products } = (await reply.json()) as { products: Product[] };
        return modelsOf(products);
      })
      .catch(() => NONE)
      .then((models) => {
        clearTimeout(wait);
        if (!gone) setFound({ ids, models });
      });
    return () => {
      gone = true;
      clearTimeout(wait);
      stop.abort();
    };
  }, [ids]);
  if (ids === "") return NONE;
  return found.ids === ids ? found.models : null;
}
