import "server-only";

import { cache } from "react";

import { getAccess } from "../auth/session";
import { myFolders } from "../folders/mine";
import { createServerSupabase } from "../supabase/server";
import { listPlans } from "./list";

// El menú y la página piden lo mismo en la misma visita: así se lee una sola vez.
export const myPlans = cache(async () => {
  const [plans, folders] = await Promise.all([
    listPlans(await createServerSupabase()),
    myFolders(),
  ]);
  // null: plano suelto, también si su proyecto está en la papelera.
  return plans.map((plan) => ({
    ...plan,
    folderId: folders?.find((folder) => folder.planIds.includes(plan.id))?.id ?? null,
  }));
});
export const myAccess = cache(getAccess);
