import type { PlanDoc } from "@arquiagent/plan-contract";
import type { Models } from "@arquiagent/scene-view";
import { useEffect, useState } from "react";

import type { Product } from "../../lib/library/types";

const NONE: Models = new Map();

export interface Library {
  /** null: todavía no se sabe cuáles hay. */
  models: Models | null;
  products: readonly Product[];
  /** No contestó: puede haber archivos que no se van a ver. */
  failed: boolean;
}
const EMPTY: Library = { models: NONE, products: [], failed: false };
const FAILED: Library = { models: NONE, products: [], failed: true };
const ASKING: Library = { models: null, products: [], failed: false };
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
 * Los 3D de lo que está en el plano. Si la librería no contesta no se avisa: las piezas se ven igual,
 * con la forma dibujada y sus medidas.
 */
export function useModels(plan: PlanDoc, proposal: PlanDoc | null): Library {
  const [found, setFound] = useState<Library & { ids: string }>({ ids: "", ...EMPTY });
  const ids = productsIn([plan, proposal]).join(",");
  useEffect(() => {
    if (ids === "") return;
    const stop = new AbortController();
    let gone = false;
    const wait = setTimeout(() => stop.abort(), WAIT_MS);
    fetch(`/api/libreria?ids=${ids}`, { signal: stop.signal })
      .then(async (reply) => {
        if (!reply.ok) return FAILED;
        const { products } = (await reply.json()) as { products: Product[] };
        return { models: modelsOf(products), products, failed: false };
      })
      .catch(() => FAILED)
      .then((library) => {
        clearTimeout(wait);
        if (!gone) setFound({ ids, ...library });
      });
    return () => {
      gone = true;
      clearTimeout(wait);
      stop.abort();
    };
  }, [ids]);
  if (ids === "") return EMPTY;
  return found.ids === ids ? found : ASKING;
}
