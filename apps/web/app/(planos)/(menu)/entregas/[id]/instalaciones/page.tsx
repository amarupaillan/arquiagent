import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LinkButton, PageHead } from "../../../../../../components/menu/parts";
import { FileCards } from "../../../../../../components/quote/file-cards";
import { ServicePanel, SourcesPanel } from "../../../../../../components/services/services-view";
import { CAN_QUOTE } from "../../../../../../lib/auth/roles";
import { requireMember } from "../../../../../../lib/auth/session";
import { PlanError } from "../../../../../../lib/plans/errors";
import { parseProjectId } from "../../../../../../lib/project-id";
import { servicesHref } from "../../../../../../lib/services/file";
import { loadServices } from "../../../../../../lib/services/store";
import { EXISTING_TITLE, LIMITS_TEXT, powerText } from "../../../../../../lib/services/text";
import { createServerSupabase } from "../../../../../../lib/supabase/server";

const TITLE = "Cuadro de instalaciones";
export const metadata: Metadata = { title: TITLE };

export default async function ServicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const { version } = await searchParams;
  const view = await loadServices(
    await createServerSupabase(),
    member,
    id,
    typeof version === "string" ? version : undefined,
  ).catch((error: unknown) => {
    if (error instanceof PlanError) return error;
    throw error;
  });
  if (view instanceof PlanError) {
    if (view.status === 404) notFound();
    return (
      <PageHead title={TITLE} text={view.message}>
        <LinkButton href="/entregas" icon="back" outline>
          Entregas
        </LinkButton>
      </PageHead>
    );
  }
  const { table } = view;
  const { id: versionId, seq, isLast } = view.version;
  return (
    <>
      <PageHead
        named
        title={view.name}
        text={`${TITLE} · versión ${seq}${isLast ? ", la última" : ""}`}
      >
        <LinkButton href="/entregas" icon="back" outline>
          Entregas
        </LinkButton>
        <LinkButton href={`/entregas/${id}?version=${versionId}`} outline>
          Equipos y cotización
        </LinkButton>
        <LinkButton href={`/planos/${id}`} outline>
          Abrir el plano
        </LinkButton>
      </PageHead>
      <div className="space-y-3.5">
        {isLast ? null : (
          <p className="bg-pencil-soft text-ink rounded-xl px-4 py-3">
            Está viendo una versión anterior, con las fichas de hoy.
          </p>
        )}
        {table.rows.length + table.existing.length === 0 ? (
          <p className="bg-sheet shadow-card rounded-xl p-4">Este plano no tiene equipos.</p>
        ) : (
          <>
            <section aria-label="Resumen" className="bg-sheet shadow-card rounded-xl p-4">
              <p className="font-medium">{powerText(table.power)}</p>
              <p className="text-ink-soft mt-1 text-sm">{LIMITS_TEXT}</p>
            </section>
            {CAN_QUOTE.includes(member.role) ? (
              <FileCards
                what="el cuadro de instalaciones"
                plan={view.name}
                hrefOf={(format) => servicesHref(id, versionId, format)}
                stamp={JSON.stringify(table)}
              />
            ) : null}
            {table.rows.length > 0 ? (
              <ServicePanel title="Equipos nuevos" rows={table.rows} />
            ) : null}
            {table.existing.length > 0 ? (
              <ServicePanel title={EXISTING_TITLE} rows={table.existing} />
            ) : null}
            <SourcesPanel table={table} />
          </>
        )}
      </div>
    </>
  );
}
