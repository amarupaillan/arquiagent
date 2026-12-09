import type { ReactNode } from "react";

import "./globals.css";
import { APP_NAME } from "../lib/app-name";

export const metadata = { title: APP_NAME };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body>{children}</body>
    </html>
  );
}
