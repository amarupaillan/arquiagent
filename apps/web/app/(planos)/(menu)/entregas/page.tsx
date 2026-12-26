import type { Metadata } from "next";
import Link from "next/link";

import { MenuIcon } from "../../../../components/menu/icons";
import { LinkButton, PageHead, Panel } from "../../../../components/menu/parts";
import { PlanCover } from "../../../../components/menu/plan-tile";
import { ShareButton } from "../../../../components/menu/share-button";
import { PlanFilter } from "../../../../components/plan/plan-filter";
import { Button } from "../../../../components/ui/button";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import {
  type Delivery,
  type DeliveryVersion,
  deliveriesOf,
  savedVersions,
} from "../../../../lib/plans/deliveries";
import { factsOf } from "../../../../lib/plans/facts";
import { MAX_PLANS } from "../../../../lib/plans/list";
import { myPlans } from "../../../../lib/plans/mine";
import { SHEET_TYPES, type SheetFormat } from "../../../../lib/plans/sheet-file";
import { when } from "../../../../lib/plans/when";
import { createServerSupabase } from "../../../../lib/supabase/server";

export const metadata: Metadata = { title: "Entregas" };

export default async function DeliveriesPage() {
  const member = await requireMember();
  // Bajar archivos es de quien dibuja, igual que en la mesa (api/planos/[id]/archivo).
  const canDownload = CAN_DRAW.includes(member.role);
  const plans = await myPlans();
  const versions = await savedVersions(
    await createServerSupabase(),
    plans.map((plan) => plan.id),
  );
  const { ready, waiting } = deliveriesOf(plans, versions);
  const now = new Date();
  return (
    <>
      <PageHead
        title="Entregas"
        text="El PDF, el DXF, el IFC (BIM), la cotización y el cuadro de instalaciones de cada plano, para bajar o compartir. Salen marcados como borrador."
      />
      {canDownload ? null : (
        <p className="bg-sheet shadow-card mb-3.5 rounded-xl p-4">
          Su cuenta puede ver los planos, pero no bajar los archivos.
        </p>
      )}
      {ready.length === 0 ? (
        <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
          <h2 className="text-lg font-semibold">Todavía no hay nada que entregar</h2>
          <p className="max-w-prose">
            Cuando un plano tenga una versión aceptada, sus archivos aparecen aquí.
          </p>
          <LinkButton href="/planos" icon="folder">
            Ver mis planos
          </LinkButton>
        </div>
      ) : (
        <PlanFilter
          items={ready.map((delivery) => ({
            id: delivery.plan.id,
            text: [delivery.plan.name, ...factsOf(delivery.plan).rooms].join(" "),
            card: <DeliveryTile delivery={delivery} canDownload={canDownload} now={now} />,
          }))}
        />
      )}
      {waiting.length > 0 ? (
        <div className="mt-3.5">
          <Panel title="Todavía sin archivos">
            <ul>
              {waiting.map((plan) => (
                <li key={plan.id} className="border-line/70 border-t">
                  <Link
                    href={`/planos/${plan.id}`}
                    className="hover:bg-paper flex min-h-11 items-center gap-3 px-3.5 py-2.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2">{plan.name}</span>
                      <span className="text-ink-soft block text-sm">
                        {plan.pending
                          ? "Tiene una propuesta por aceptar"
                          : plan.doc
                            ? "Todavía sin dibujo"
                            : "Está guardado, pero no lo puedo mostrar"}
                      </span>
                    </span>
                    <MenuIcon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}
      {plans.length === MAX_PLANS ? (
        <p className="text-ink-soft mt-4 text-sm">
          Se muestran los {MAX_PLANS} planos creados más recientemente. Los demás siguen guardados.
        </p>
      ) : null}
    </>
  );
}

const fileHref = (planId: string, version: DeliveryVersion, format: SheetFormat): string =>
  `/api/planos/${planId}/archivo?version=${version.id}&formato=${format}`;

function DeliveryTile({
  delivery: { plan, doc, latest, earlier },
  canDownload,
  now,
}: {
  delivery: Delivery;
  canDownload: boolean;
  now: Date;
}) {
  // El dibujo es el que sale en el archivo, no la propuesta que está por aceptar.
  const drawn = { ...plan, doc };
  return (
    <article className="bg-sheet shadow-card flex h-full flex-col overflow-hidden rounded-xl">
      <PlanCover plan={drawn} drawing={factsOf(drawn).drawing} />
      <div className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <h2 className="leading-snug font-medium">
          <Link href={`/planos/${plan.id}`} className="line-clamp-2 hover:underline">
            {plan.name}
          </Link>
        </h2>
        <p className="text-ink-soft text-sm">
          Versión {latest.seq} · {when(latest.at, now)}
        </p>
        {plan.pending ? (
          <p className="text-pencil mt-1 text-sm">
            Hay una propuesta por aceptar: no va en estos archivos.
          </p>
        ) : null}
        {earlier.length > 0 ? (
          <Link
            href={`/planos/${plan.id}/comparar`}
            className="hover:bg-ink/5 -mx-2 flex min-h-11 items-center rounded-lg px-2 font-medium underline underline-offset-4"
          >
            Comparar versiones
          </Link>
        ) : null}
        <div className="mt-auto pt-3">
          <Button asChild variant="outline" className="min-h-11 w-full px-2 text-sm">
            <Link href={`/entregas/${plan.id}`} aria-label={`Equipos y cotización de ${plan.name}`}>
              Equipos y cotización
            </Link>
          </Button>
          <Button asChild variant="outline" className="mt-2 min-h-11 w-full px-2 text-sm">
            <Link
              href={`/entregas/${plan.id}/instalaciones`}
              aria-label={`Cuadro de instalaciones de ${plan.name}`}
            >
              Cuadro de instalaciones
            </Link>
          </Button>
        </div>
        {canDownload ? (
          <div className="space-y-2 pt-2">
            <FileRow plan={plan} version={latest} format="pdf" />
            <FileRow plan={plan} version={latest} format="dxf" />
            <FileRow plan={plan} version={latest} format="ifc" />
            {earlier.length > 0 ? (
              <details>
                <summary className="hover:bg-ink/5 flex min-h-11 cursor-pointer items-center rounded-lg px-2 font-medium">
                  Versiones anteriores ({earlier.length})
                </summary>
                <ul>
                  {earlier.map((version) => (
                    <li
                      key={version.id}
                      className="border-line/70 flex items-center gap-1 border-t pl-2"
                    >
                      <span className="min-w-0 flex-1 py-1.5 text-sm">
                        Versión {version.seq}
                        <span className="text-ink-soft block">{when(version.at, now)}</span>
                      </span>
                      {(["pdf", "dxf", "ifc"] as const).map((format) => (
                        <FileLink
                          key={format}
                          plan={plan}
                          version={version}
                          format={format}
                          className="hover:bg-ink/5 grid min-h-11 min-w-11 place-items-center rounded-lg text-sm font-medium"
                        >
                          {format.toUpperCase()}
                        </FileLink>
                      ))}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

interface FileProps {
  plan: { id: string; name: string };
  version: DeliveryVersion;
  format: SheetFormat;
}

function FileRow({ plan, version, format }: FileProps) {
  return (
    <div className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1.5">
      <span className="text-sm font-semibold">{format.toUpperCase()}</span>
      <Button asChild variant="outline" className="min-h-11 px-2 text-sm">
        <FileLink plan={plan} version={version} format={format}>
          {format === "pdf" ? "Abrir" : "Descargar"}
        </FileLink>
      </Button>
      <ShareButton
        // Con una versión nueva se hace el archivo de nuevo.
        key={version.id}
        href={fileHref(plan.id, version, format)}
        label={`Compartir el ${format.toUpperCase()} de ${plan.name}`}
        type={SHEET_TYPES[format]}
      />
    </div>
  );
}

/** Enlace normal: el PDF se abre en otra pestaña; el DXF y el IFC se descargan. */
function FileLink({
  plan,
  version,
  format,
  className,
  children,
}: FileProps & { className?: string; children: string }) {
  const verb = format === "pdf" ? "Abrir" : "Descargar";
  return (
    <a
      href={fileHref(plan.id, version, format)}
      target={format === "pdf" ? "_blank" : undefined}
      aria-label={`${verb} el ${format.toUpperCase()} de ${plan.name}, versión ${version.seq}`}
      className={className}
    >
      {children}
    </a>
  );
}
