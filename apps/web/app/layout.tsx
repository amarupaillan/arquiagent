import type { Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import "./globals.css";
import { APP_NAME } from "../lib/app-name";

export const metadata = { title: APP_NAME };
export const viewport: Viewport = { themeColor: "#e6eaec" };

// Barlow (licencia OFL, ver fonts/OFL.txt): letra de la familia DIN, la de los planos técnicos.
const barlow = localFont({
  src: [
    { path: "./fonts/Barlow-Regular.woff2", weight: "400" },
    { path: "./fonts/Barlow-Medium.woff2", weight: "500" },
    { path: "./fonts/Barlow-SemiBold.woff2", weight: "600" },
  ],
  variable: "--font-barlow",
  display: "swap",
});
const barlowCondensed = localFont({
  src: [{ path: "./fonts/BarlowSemiCondensed-Medium.woff2", weight: "500" }],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body>{children}</body>
    </html>
  );
}
