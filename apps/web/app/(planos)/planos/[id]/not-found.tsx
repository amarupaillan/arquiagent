import Link from "next/link";

import { PageHeader } from "../../../../components/plan/page-header";
import { StatusMessage } from "../../../../components/status-page";
import { Button } from "../../../../components/ui/button";

export default function PlanNotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader current={null} />
      <main className="flex flex-1 flex-col">
        <StatusMessage
          title="Ese plano no existe"
          actions={
            <Button asChild size="lg">
              <Link href="/planos">Ver mis planos</Link>
            </Button>
          }
        >
          <p>Puede que el enlace esté incompleto o que el plano sea de otra organización.</p>
        </StatusMessage>
      </main>
    </div>
  );
}
