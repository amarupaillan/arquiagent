import type { Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";
import { APP_NAME } from "../lib/app-name";
import { jaro, plex } from "./fonts/fonts";

export const metadata = { title: APP_NAME };
export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL" className={`${plex.variable} ${jaro.variable}`}>
      <body>{children}</body>
    </html>
  );
}
