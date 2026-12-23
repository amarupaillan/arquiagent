import "server-only";

import type { Member } from "../../auth/session";
import type { Db } from "../../plans/store";
import { needsWritten } from "./written";
import { createVault, keyFileOf, type Vault } from "./vault";

/** Las cuentas son de cada persona: se abren con su sesión. */
export const accountsOf = (db: Db, { userId }: Member): Vault =>
  createVault({ db, userId, keyFile: keyFileOf() });

/** Si se pueden bajar archivos de un sitio. Si no se alcanza a saber, no se baja. */
export async function mayDownload(db: Db, member: Member, site: string): Promise<boolean> {
  if (!needsWritten(site)) return true;
  try {
    const { termsAt, permission } = await accountsOf(db, member).view(member.orgId, site);
    return Boolean(termsAt && permission);
  } catch {
    console.error(JSON.stringify({ event: "supplier_permission_unread" }));
    return false;
  }
}
