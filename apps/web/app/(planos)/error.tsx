"use client";

import Link from "next/link";

import { AppBar, HomeLink } from "../../components/app-bar";
import { StatusMessage } from "../../components/status-page";
import { Button } from "../../components/ui/button";

export default function PlansError({ reset }: { reset: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppBar>
        <HomeLink />
      </AppBar>
      <main className="flex flex-1 flex-col">
        <StatusMessage
          title="No pude cargar esta página"
          actions={
            <>
              <Button type="button" size="lg" onClick={reset}>
                Volver a intentar
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/planos">Ir a mis planos</Link>
              </Button>
            </>
          }
        >
          <p>Puede ser la conexión. Sus planos siguen guardados.</p>
        </StatusMessage>
      </main>
    </div>
  );
}
