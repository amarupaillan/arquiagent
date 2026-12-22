import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Doc } from "@arquiagent/plan-core";
import type { SceneDoc } from "@arquiagent/scene-core";

import { PhotoFacts, type SavedPhoto } from "./types.ts";

/**
 * Las fotos del render, en una carpeta de este computador. Cada una queda con el plano y la maqueta de
 * los que salió: aunque después cambien, siempre se puede saber qué mostraba.
 *
 *   <carpeta>/fotos/<organización>/<plano>/<foto>/foto.jpg, plano.json, maqueta.json, datos.json
 */
export interface PhotoStore {
  save(place: PhotoPlace, photo: NewPhoto): Promise<SavedPhoto>;
  /** Las de un plano, la más nueva primero. Una que no se puede leer se salta. */
  list(place: PhotoPlace): Promise<SavedPhoto[]>;
  /** null: no existe. */
  image(place: PhotoPlace, id: string): Promise<Uint8Array | null>;
}

/** Los dos salen de la sesión y de la base, nunca de lo que mande la pantalla. */
export interface PhotoPlace {
  orgId: string;
  planId: string;
}

export interface NewPhoto {
  image: Uint8Array;
  plan: Doc;
  scene: SceneDoc;
  facts: PhotoFacts;
}

/** Por plano. Cada una pesa cerca de 1 MB. */
export const MAX_PHOTOS = 200;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PHOTO_ID = /^\d{8}T\d{6}-[0-9a-f]{8}$/;

export function createPhotoStore(root: string, now: () => Date = () => new Date()): PhotoStore {
  const folderOf = ({ orgId, planId }: PhotoPlace): string => {
    if (!UUID.test(orgId) || !UUID.test(planId)) throw new Error("photo place is not an id");
    return join(root, "fotos", orgId.toLowerCase(), planId.toLowerCase());
  };
  const ids = async (folder: string): Promise<string[]> => {
    try {
      return (await readdir(folder))
        .filter((name) => PHOTO_ID.test(name))
        .sort()
        .reverse();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  };
  return {
    async save(place, { image, plan, scene, facts }) {
      const folder = folderOf(place);
      if ((await ids(folder)).length >= MAX_PHOTOS) throw new PhotosFull();
      const at = now();
      const stamp = at.toISOString().replace(/[-:]/g, "").slice(0, 15);
      const id = `${stamp}-${randomBytes(4).toString("hex")}`;
      const saved: SavedPhoto = { ...facts, id, at: at.toISOString() };
      // Se arma al lado y se cambia de nombre: nunca queda una foto sin su plano.
      const draft = join(folder, `.${id}`);
      await mkdir(draft, { recursive: true });
      try {
        await Promise.all([
          writeFile(join(draft, "foto.jpg"), image),
          writeFile(join(draft, "plano.json"), JSON.stringify(plan, null, 1)),
          writeFile(join(draft, "maqueta.json"), JSON.stringify(scene, null, 1)),
          writeFile(join(draft, "datos.json"), JSON.stringify(saved, null, 1)),
        ]);
        await rename(draft, join(folder, id));
      } catch (error) {
        await rm(draft, { recursive: true, force: true });
        throw error;
      }
      return saved;
    },
    async list(place) {
      const folder = folderOf(place);
      const read = await Promise.all(
        (await ids(folder)).map(async (id) => {
          try {
            const facts = JSON.parse(await readFile(join(folder, id, "datos.json"), "utf8"));
            const { at } = facts as { at: string };
            return { ...PhotoFacts.parse(facts), id, at };
          } catch {
            return null;
          }
        }),
      );
      return read.filter((photo) => photo !== null);
    },
    async image(place, id) {
      if (!PHOTO_ID.test(id)) return null;
      try {
        return await readFile(join(folderOf(place), id, "foto.jpg"));
      } catch {
        return null;
      }
    },
  };
}

export class PhotosFull extends Error {}

/** Dónde guarda este servidor. null: no tiene dónde, y la foto solo se puede descargar. */
export function photoStore(
  env: Readonly<Record<string, string | undefined>> = process.env,
): PhotoStore | null {
  const root =
    env.ARQUIAGENT_DEMO === "1" ? env.ARQUIAGENT_DEMO_DIR || ".demo" : env.ARQUIAGENT_DATA_DIR;
  return root ? createPhotoStore(resolve(root)) : null;
}
