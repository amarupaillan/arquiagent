import type { SceneDoc } from "@arquiagent/scene-core";

import type { PhotoSent, SavedPhoto } from "../../lib/photos/types";
import { ask, type Reply } from "../plan/request";

/** Guarda la foto en el computador, junto con su plano y su maqueta. */
export function sendPhoto(
  planId: string,
  image: Blob,
  scene: SceneDoc,
  facts: PhotoSent,
): Promise<Reply<{ photo: SavedPhoto }>> {
  const form = new FormData();
  form.set("photo", image, "foto.png");
  form.set("scene", JSON.stringify(scene));
  form.set("facts", JSON.stringify(facts));
  return ask(`/api/planos/${planId}/fotos`, { method: "POST", body: form });
}

export async function listPhotos(planId: string): Promise<SavedPhoto[]> {
  const reply = await ask<{ photos: SavedPhoto[] }>(`/api/planos/${planId}/fotos`);
  return reply.ok ? reply.data.photos : [];
}

export const photoUrl = (planId: string, id: string): string => `/api/planos/${planId}/fotos/${id}`;
