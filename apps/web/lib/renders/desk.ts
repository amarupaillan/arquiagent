import "server-only";

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Doc } from "@arquiagent/plan-core";

import type { Member } from "../auth/session";
import { readyBounds } from "../library/glb";
import { listProducts, openFile } from "../library/store";
import { dataRoot, photoStore } from "../photos/store";
import type { Db } from "../plans/store";
import { createRenderBudget, monthlyCapUsd } from "./budget";
import { type BundleOrder, sceneBundle } from "./bundle";
import { renderEngine } from "./engine";
import { createRenderDesk, type RenderDesk, RenderRefused } from "./jobs";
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
  const none = { engine: null, biggest: 0, most: { borrador: 0, normal: 0, grande: 0 } };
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

/** Con la escena, cabe en lo que recibe el motor (200 MB). */
const MOST_MODELS = 150 * 1024 * 1024;

/**
 * Los 3D de los productos del plano, a una carpeta. Si uno no llega se dice cuál, y no se manda: la
 * lista que confirmó dice que sale con su 3D. Con `plain` aceptó que salga con su forma simple.
 */
export async function fetchModels(
  db: Db,
  member: Member,
  plan: Doc,
  folder: string,
  plain: boolean,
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
  let total = 0;
  for (const { id, name, model3d } of products) {
    if (!model3d?.ready || !model3d.bounds) continue;
    const bytes = await openFile(db, member, id, "modelo").then(
      async ({ blob }) => new Uint8Array(await blob.arrayBuffer()),
      () => null,
    );
    // Se mira el archivo mismo, no lo que dice la base: quien escribe ahí puede no ser la app.
    const bounds = bytes && readyBounds(bytes);
    if (!bytes || !bounds) {
      console.error(JSON.stringify({ event: "render_model_missing" }));
      if (plain) continue;
      throw new RenderRefused(
        "MODEL_MISSING",
        `No pude traer el 3D de «${name}». Inténtelo de nuevo, o mándelo con su forma simple.`,
      );
    }
    total += bytes.length;
    if (total > MOST_MODELS) {
      throw new RenderRefused(
        "TOO_BIG",
        "Los 3D de los productos de este plano pesan demasiado para un solo render.",
      );
    }
    const path = join(folder, `${id}.glb`);
    await writeFile(path, bytes);
    found.push({ id, path, bounds });
  }
  return found;
}
