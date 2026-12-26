import "server-only";

import { cache } from "react";

import { getAccess } from "../auth/session";
import { createServerSupabase } from "../supabase/server";
import { listDocuments } from "./documents";
import { listFolders } from "./store";

// Lecturas para las páginas. null: la base todavía no tiene proyectos.
export const myFolders = cache(async () => {
  const { member } = await getAccess();
  return member ? listFolders(await createServerSupabase(), member) : null;
});

export async function myTrashedFolders() {
  const { member } = await getAccess();
  return member ? listFolders(await createServerSupabase(), member, { trashed: true }) : null;
}

export async function myDocuments(folderId: string) {
  const { member } = await getAccess();
  return member ? listDocuments(await createServerSupabase(), member, folderId) : [];
}
