import type { ReactNode } from "react";

import { Wordmark } from "./brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

/** Pantallas de ingreso: la marca arriba y una sola tarjeta centrada sobre el papel. */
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
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 py-10">
      <Wordmark />
      <Card className="w-full max-w-md">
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
