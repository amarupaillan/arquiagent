import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { readPlan } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { SceneDoc } from "@arquiagent/scene-core";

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
  /** Las últimas de varios planos, juntas, y cuántas hay guardadas de cada uno. */
  recent(orgId: string, planIds: readonly string[], max: number): Promise<RecentPhotos>;
  /** Una foto con el plano y la maqueta de los que salió. null: no existe. */
  open(place: PhotoPlace, id: string): Promise<OpenPhoto | null>;
}

export interface RecentPhotos {
  photos: Array<{ planId: string; photo: SavedPhoto }>;
  /** Solo los planos que tienen alguna. */
  counts: Map<string, number>;
}

export interface OpenPhoto {
  photo: SavedPhoto;
  /** null: está guardado, pero esta versión de la app no lo entiende. */
  plan: Doc | null;
  scene: SceneDoc | null;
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
      const read = await Promise.all((await ids(folder)).map((id) => factsIn(folder, id)));
      return read.filter((photo) => photo !== null);
    },
    async recent(orgId, planIds, max) {
      const found = await Promise.all(
        planIds.map(async (planId) => ({ planId, ids: await ids(folderOf({ orgId, planId })) })),
      );
      // El nombre parte con la fecha: ordena sin abrir las fotos que no se van a mostrar.
      const latest = found
        .flatMap(({ planId, ids: mine }) => mine.map((id) => ({ planId, id })))
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, max);
      const read = await Promise.all(
        latest.map(async ({ planId, id }) => {
          const photo = await factsIn(folderOf({ orgId, planId }), id);
          return photo && { planId, photo };
        }),
      );
      return {
        photos: read.filter((item) => item !== null),
        counts: new Map(
          found.filter((item) => item.ids.length > 0).map((item) => [item.planId, item.ids.length]),
        ),
      };
    },
    async open(place, id) {
      if (!PHOTO_ID.test(id)) return null;
      const folder = folderOf(place);
      const photo = await factsIn(folder, id);
      if (!photo) return null;
      const [plan, scene] = await Promise.all([
        jsonIn(folder, id, "plano.json").then(readPlan),
        jsonIn(folder, id, "maqueta.json").then((raw) => SceneDoc.safeParse(raw)),
      ]);
      return {
        photo,
        plan: plan.ok ? (plan.plan as Doc) : null,
        scene: scene.success ? scene.data : null,
      };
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

/** null: no está, o no es JSON. */
async function jsonIn(folder: string, id: string, file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(folder, id, file), "utf8"));
  } catch {
    return null;
  }
}

async function factsIn(folder: string, id: string): Promise<SavedPhoto | null> {
  const raw = await jsonIn(folder, id, "datos.json");
  const facts = PhotoFacts.safeParse(raw);
  return facts.success ? { ...facts.data, id, at: (raw as { at: string }).at } : null;
}

export class PhotosFull extends Error {}

/** Dónde guarda este servidor. null: no tiene dónde, y la foto solo se puede descargar. */
export function photoStore(
  env: Readonly<Record<string, string | undefined>> = process.env,
): PhotoStore | null {
  const root = dataRoot(env);
  return root === null ? null : createPhotoStore(root);
}

/** La carpeta de este servidor para lo que no va en la base. null: no tiene. */
export function dataRoot(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const root =
    env.ARQUIAGENT_DEMO === "1" ? env.ARQUIAGENT_DEMO_DIR || ".demo" : env.ARQUIAGENT_DATA_DIR;
  return root ? resolve(root) : null;
}
