import type { Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";
import { APP_NAME } from "../lib/app-name";
import { THEME_SCRIPT } from "../lib/theme";
import { jaro, plex } from "./fonts/fonts";

export const metadata = { title: APP_NAME };
export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // El tema se pone antes de que React parta: por eso la etiqueta puede venir distinta.
    <html lang="es-CL" className={`${plex.variable} ${jaro.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
