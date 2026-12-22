import "server-only";

import { cache } from "react";

import { getAccess } from "../auth/session";
import { createServerSupabase } from "../supabase/server";
import { listPlans } from "./list";

// El menú y la página piden lo mismo en la misma visita: así se lee una sola vez.
export const myPlans = cache(async () => listPlans(await createServerSupabase()));
export const myAccess = cache(getAccess);
