import type { ReactNode } from "react";

import { AppHeader } from "../../components/app-header";
import { requireMember } from "../../lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const member = await requireMember();
  return (
    <>
      <AppHeader member={member} />
      <div className="mx-auto max-w-5xl p-6">{children}</div>
    </>
  );
}
