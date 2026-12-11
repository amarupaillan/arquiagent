import type { ReactNode } from "react";

import { requireMember } from "../../lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PlansLayout({ children }: { children: ReactNode }) {
  await requireMember();
  return children;
}
