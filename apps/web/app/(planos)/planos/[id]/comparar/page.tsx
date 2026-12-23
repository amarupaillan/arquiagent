import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { type ComparedSide, CompareView } from "../../../../../components/compare/compare-view";
import { PageHeader } from "../../../../../components/plan/page-header";
import { StatusMessage } from "../../../../../components/status-page";
import { Button } from "../../../../../components/ui/button";
import { CAN_DRAW } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { type ComparedVersion, loadComparison } from "../../../../../lib/compare/load";
import { PlanError } from "../../../../../lib/plans/errors";
import { parseProjectId } from "../../../../../lib/project-id";
import { createServerSupabase } from "../../../../../lib/supabase/server";

type Param = string | string[] | undefined;
interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ antes?: Param; despues?: Param }>;
}

export const metadata: Metadata = { title: "Comparar versiones" };

export default async function ComparePage({ params, searchParams }: Props) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const { antes, despues } = await searchParams;
  const one = (value: Param): string | undefined => (typeof value === "string" ? value : undefined);
  const loaded = await loadComparison(await createServerSupabase(), member.orgId, id, {
    before: one(antes),
    after: one(despues),
  }).catch((error: unknown) => {
    // En la papelera, sin poder leerse o con una versión que no es suya: se dice cuál.
    if (error instanceof PlanError) return error;
    throw error;
  });
  if (!loaded) notFound();
  if (loaded instanceof PlanError) {
    return <Notice id={id} title="No puedo comparar" text={loaded.message} />;
  }
  if (!loaded.pair) {
    return (
      <Notice
        id={id}
        title="Hay una sola versión"
        text="Cada cambio que acepte queda guardado como una versión. Con dos ya se puede comparar."
      />
    );
  }
  const { before, after } = loaded.pair;
  // La dirección dice cuáles son: el enlace guardado sigue mostrando lo mismo mañana.
  if (one(antes) === undefined || one(despues) === undefined) {
    redirect(`/planos/${id}/comparar?antes=${before.version.id}&despues=${after.version.id}`);
  }
  const side = ({ version, doc }: ComparedVersion): ComparedSide => ({
    id: version.id,
    seq: version.seq,
    doc,
  });
  return (
    <CompareView
      plan={loaded.plan}
      versions={loaded.versions}
      before={side(before)}
      after={side(after)}
      canDownload={CAN_DRAW.includes(member.role)}
    />
  );
}

function Notice({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PageHeader current={null} />
      <main className="flex flex-1 flex-col">
        <StatusMessage
          title={title}
          actions={
            <Button asChild size="lg">
              <Link href={`/planos/${id}`}>Volver al plano</Link>
            </Button>
          }
        >
          <p>{text}</p>
        </StatusMessage>
      </main>
    </div>
  );
}
