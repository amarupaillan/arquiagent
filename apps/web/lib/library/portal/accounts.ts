import "server-only";

import type { Member } from "../../auth/session";
import { demoMode } from "../../demo/flag";
import { createAdminSupabase } from "../../supabase/admin";
import { createDbVault, sealKey } from "./db-vault";
import { needsWritten } from "./written";
import { type Vault, vault } from "./vault";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Dónde están las cuentas de proveedores. Con `SUPPLIER_SECRET_KEY` van cifradas en la base; sin ella, en
 * el computador donde corre la app. Nunca en las dos. null: no hay dónde guardar.
 */
export function accountsVault(env: Env = process.env): Vault | null {
  const key = demoMode() ? null : sealKey(env);
  return key ? createDbVault(createAdminSupabase, key) : vault(env);
}

/** Si se pueden bajar archivos de un sitio. Si no se alcanza a saber, no se baja. */
export async function mayDownload(
  member: Member,
  site: string,
  open: () => Vault | null = accountsVault,
): Promise<boolean> {
  if (!needsWritten(site)) return true;
  try {
    const account = await open()?.view(member.orgId, site);
    return Boolean(account?.termsAt && account.permission);
  } catch {
    console.error(JSON.stringify({ event: "supplier_permission_unread" }));
    return false;
  }
}
