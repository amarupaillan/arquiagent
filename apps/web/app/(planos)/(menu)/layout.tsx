import type { ReactNode } from "react";

import { SideNav } from "../../../components/menu/side-nav";
import "../../../components/menu/menu.css";
import { CAN_DRAW } from "../../../lib/auth/roles";
import { byLastChange } from "../../../lib/plans/home";
import { myAccess, myPlans } from "../../../lib/plans/mine";

/** Menú lateral de las páginas fuera de la mesa de dibujo. El permiso ya lo revisó el layout de arriba. */
export default async function MenuLayout({ children }: { children: ReactNode }) {
  // Si la lista falla, el menú igual sirve; la página que la necesita avisa por su cuenta.
  const [{ member }, plans] = await Promise.all([myAccess(), myPlans().catch(() => [])]);
  return (
    <div className="menu-theme hoja sm:grid sm:grid-cols-[min(11.875rem,42vw)_minmax(0,1fr)] lg:grid-cols-[min(14.125rem,42vw)_minmax(0,1fr)]">
      <SideNav
        canDraw={member !== null && CAN_DRAW.includes(member.role)}
        who={member?.displayName ?? member?.email ?? "Mi cuenta"}
        plans={byLastChange(plans)
          .slice(0, 5)
          .map(({ id, name }) => ({ id, name }))}
      />
      <main className="px-4 pt-3 pb-14 sm:pt-5.5 lg:px-6.5">
        <div className="mx-auto max-w-[1180px]">{children}</div>
      </main>
    </div>
  );
}
