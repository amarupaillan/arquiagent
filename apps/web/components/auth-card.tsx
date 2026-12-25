import type { ReactNode } from "react";

import { Logo } from "./brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

/** Pantallas de ingreso: la marca y una sola tarjeta. Al lado en el iPad acostado, arriba si no cabe. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="bg-chrome grid min-h-dvh place-content-center items-center justify-items-center gap-10 px-4 py-10 lg:grid-cols-[1fr_1fr] lg:place-content-stretch lg:p-0">
      <Logo stacked className="h-20 lg:h-44" />
      <Card className="w-full max-w-md max-lg:w-[min(28rem,calc(100vw-2rem))]">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}

/** Enlace de texto con área de toque de 48 px. */
export const TEXT_LINK =
  "text-ink inline-flex min-h-12 items-center font-medium underline underline-offset-4 hover:decoration-2";
