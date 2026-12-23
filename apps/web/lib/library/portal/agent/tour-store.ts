import "server-only";

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { Member } from "../../../auth/session";
import { orgFileName } from "../../../jsonl";
import { PlanError } from "../../../plans/errors";
import { dataDir } from "../vault";
import type { Tour } from "./tour";

/** Hasta dónde llegó el recorrido de cada persona en cada portal. Está en el computador, no en la base. */
const SITE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
function fileOf({ orgId, userId }: Member, site: string): string | null {
  const dir = dataDir();
  if (!SITE.test(site) || site.includes("..")) throw new Error("sitio inválido");
  if (!/^[\da-f-]{36}$/i.test(userId)) throw new Error("persona inválida");
  const org = orgFileName(orgId).replace(/\.jsonl$/, "");
  return dir && join(dir, "suppliers", org, `${site}.${userId}.tour.json`);
}

export async function readTour(member: Member, site: string): Promise<Tour | null> {
  const file = fileOf(member, site);
  if (!file) return null;
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Tour;
    const whole = [value.queue, value.seen, value.items, value.problems].every(Array.isArray);
    return whole && typeof value.permission === "string" ? value : null;
  } catch {
    // Lo guardado está en la librería: se puede recorrer de nuevo sin repetir nada.
    console.error(JSON.stringify({ event: "portal_tour_unreadable" }));
    return null;
  }
}

export async function writeTour(member: Member, site: string, tour: Tour): Promise<void> {
  const file = fileOf(member, site);
  if (!file) {
    throw new PlanError(
      503,
      "NO_FOLDER",
      "Este servidor no puede recorrer portales. Funciona en el computador de la oficina.",
    );
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(`${file}.next`, JSON.stringify(tour), { mode: 0o600 });
  await rename(`${file}.next`, file);
}

export async function forgetTour(member: Member, site: string): Promise<void> {
  const file = fileOf(member, site);
  if (file) await rm(file, { force: true });
}
