import type { ReactNode } from "react";

import { Cabecera } from "../../components/cabecera";
import { requireMember } from "../../lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const member = await requireMember();
  return (
    <>
      <Cabecera member={member} />
      <div className="mx-auto max-w-5xl p-6">{children}</div>
    </>
  );
}
