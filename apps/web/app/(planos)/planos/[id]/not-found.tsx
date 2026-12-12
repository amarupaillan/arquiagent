import Link from "next/link";

import { Button } from "../../../../components/ui/button";

export default function PlanNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Ese plano no existe</h1>
      <Button asChild size="touch">
        <Link href="/planos">Ver mis planos</Link>
      </Button>
    </main>
  );
}
