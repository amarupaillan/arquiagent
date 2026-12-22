import type { Viewport } from "next";
import type { ReactNode } from "react";

import "../../../../components/menu/menu.css";
import "../../../../components/plan/desk.css";
import { geist } from "../../../fonts/geist";

export const viewport: Viewport = { themeColor: "#f4f5f7" };

/** La mesa de dibujo con los mismos colores y letra del menú. */
export default function DeskLayout({ children }: { children: ReactNode }) {
  return <div className={`desk-theme ${geist.variable}`}>{children}</div>;
}
