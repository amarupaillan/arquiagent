import type { ReactNode } from "react";

import "../../../../components/menu/menu.css";
import "../../../../components/plan/desk.css";

/** La mesa de dibujo con los mismos colores y letra del menú. */
export default function DeskLayout({ children }: { children: ReactNode }) {
  return <div className="desk-theme">{children}</div>;
}
