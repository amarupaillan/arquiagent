import "server-only";

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Doc } from "@arquiagent/plan-core";

import type { Member } from "../auth/session";
import { listProducts, openFile } from "../library/store";
import { dataRoot, photoStore } from "../photos/store";
import type { Db } from "../plans/store";
import { createRenderBudget, monthlyCapUsd } from "./budget";
import { type BundleOrder, sceneBundle } from "./bundle";
import { renderEngine } from "./engine";
import { createRenderDesk, type RenderDesk } from "./jobs";
import type { RenderOffer } from "./types";

/** La mesa de renders de este servidor. null: no tiene con qué calcularlos o dónde guardarlos. */
export function renderDesk(): RenderDesk | null {
  const root = dataRoot();
  const photos = photoStore();
  const configured = renderEngine();
  if (root === null || photos === null || configured.kind !== "engine") return null;
  const capUsd = monthlyCapUsd();
  const budget = createRenderBudget(root, capUsd);
  const { engine } = configured;
  return createRenderDesk({ root, engine, photos, budget, capUsd, bundle: sceneBundle });
}

/** Lo que la pantalla muestra antes de confirmar. Nunca lleva la llave ni la dirección. */
export async function renderOffer(): Promise<RenderOffer> {
  const none = { engine: null, biggest: 0, most: { normal: 0, grande: 0 } };
  const root = dataRoot();
  if (root === null) return { ...none, problem: "Este servidor no tiene dónde guardar fotos." };
  const configured = renderEngine();
  if (configured.kind === "none") return none;
  if (configured.kind === "broken") return { ...none, problem: configured.problem };
  const { name, most, biggest } = configured.engine;
  if (name === "local") return { engine: name, biggest, most };
  const cap = monthlyCapUsd();
  const spent = await createRenderBudget(root, cap).spent();
  return { engine: name, biggest, most, budget: { spent: Math.round(spent * 100) / 100, cap } };
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Los 3D de los productos del plano, a una carpeta. Uno que no llega sale con su forma simple. */
export async function fetchModels(
  db: Db,
  member: Member,
  plan: Doc,
  folder: string,
): Promise<BundleOrder["models"]> {
  const ids = [
    ...new Set(
      Object.values(plan.equipment).flatMap(({ catalog_id: id }) =>
        id !== undefined && UUID.test(id) ? [id] : [],
      ),
    ),
  ].slice(0, 100);
  if (ids.length === 0) return [];
  const products = await listProducts(db, member, { text: "", family: undefined, ids });
  const found: BundleOrder["models"] = [];
  for (const { id, model3d } of products) {
    if (!model3d?.ready || !model3d.bounds) continue;
    try {
      const { blob } = await openFile(db, member, id, "modelo");
      const path = join(folder, `${id}.glb`);
      await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
      found.push({ id, path, bounds: model3d.bounds });
    } catch {
      console.error(JSON.stringify({ event: "render_model_missing" }));
    }
  }
  return found;
}
