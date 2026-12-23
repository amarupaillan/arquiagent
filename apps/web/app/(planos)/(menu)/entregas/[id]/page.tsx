import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LinkButton, PageHead } from "../../../../../components/menu/parts";
import { ShareButton } from "../../../../../components/menu/share-button";
import {
  ChangesPanel,
  GroupPanel,
  type QuoteActions,
  StayingPanel,
  Totals,
} from "../../../../../components/quote/quote-view";
import { Button } from "../../../../../components/ui/button";
import { CAN_QUOTE } from "../../../../../lib/auth/roles";
import { requireMember } from "../../../../../lib/auth/session";
import { PlanError } from "../../../../../lib/plans/errors";
import { myPlans } from "../../../../../lib/plans/mine";
import { when } from "../../../../../lib/plans/when";
import { parseProjectId } from "../../../../../lib/project-id";
import { QUOTE_TYPES, type QuoteFormat, quoteHref } from "../../../../../lib/quote/file";
import { loadQuote, type QuoteView } from "../../../../../lib/quote/store";
import { createServerSupabase } from "../../../../../lib/supabase/server";
import { saveGroup, savePrice } from "./actions";

export const metadata: Metadata = { title: "Equipos y cotización" };

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined): string | undefined =>
  typeof value === "string" ? value : undefined;

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const member = await requireMember();
  const id = parseProjectId((await params).id);
  if (id === null) notFound();
  const { version, contra } = await searchParams;
  const [view, plans] = await Promise.all([
    loadQuote(await createServerSupabase(), member, id, {
      version: one(version),
      against: one(contra),
    }).catch((error: unknown) => {
      if (error instanceof PlanError) return error;
      throw error;
    }),
    myPlans().catch(() => []),
  ]);
  if (view instanceof PlanError) {
    if (view.status === 404) notFound();
    return (
      <PageHead title="Equipos y cotización" text={view.message}>
        <Back />
      </PageHead>
    );
  }

  const canQuote = CAN_QUOTE.includes(member.role);
  const actions: QuoteActions | null =
    canQuote && view.canSave
      ? { price: savePrice.bind(null, id), group: saveGroup.bind(null, id) }
      : null;
  const isLast = view.version.id === view.versions[0]?.id;
  const pending = plans.find((plan) => plan.id === id)?.pending ?? false;
  return (
    <>
      <PageHead
        title={view.name}
        text={`Equipos y cotización · versión ${view.version.seq}${isLast ? ", la última" : ""}`}
      >
        <Back />
        <LinkButton href={`/planos/${id}`} outline>
          Abrir el plano
        </LinkButton>
      </PageHead>
      <div className="space-y-3.5">
        {pending ? (
          <Notice>
            Hay una propuesta por aceptar en el plano. Todavía no está en esta lista: entra al
            aceptarla.
          </Notice>
        ) : null}
        {isLast ? null : <Notice>Está viendo una versión anterior, con los precios de hoy.</Notice>}
        {canQuote && !view.canSave ? (
          <Notice>
            Todavía no se pueden escribir precios aquí: falta activarlos en la base. La lista y los
            precios de la librería sí están al día.
          </Notice>
        ) : null}
        <Totals view={view} />
        {canQuote ? <Files view={view} /> : null}
        {view.versions.length > 1 ? <Versions view={view} now={new Date()} /> : null}
        <ChangesPanel view={view} />
        {view.quote.groups.map((group) => (
          <GroupPanel key={group.group} group={group} actions={actions} />
        ))}
        <StayingPanel view={view} />
        <p className="text-ink-soft text-[0.8125rem]">
          Los precios son netos, en pesos. La lista sale del plano: al aceptar un cambio se
          actualiza sola.
        </p>
      </div>
    </>
  );
}

const Back = () => (
  <LinkButton href="/entregas" icon="back" outline>
    Entregas
  </LinkButton>
);

const Notice = ({ children }: { children: string }) => (
  <p className="bg-pencil-soft text-ink rounded-xl px-4 py-3">{children}</p>
);

const FORMATS: ReadonlyArray<readonly [QuoteFormat, string]> = [
  ["pdf", "PDF"],
  ["xlsx", "Excel"],
];

function Files({ view: { planId, name, version, against } }: { view: QuoteView }) {
  return (
    <section aria-label="Archivos" className="grid gap-2 sm:grid-cols-2">
      {FORMATS.map(([format, title]) => {
        const href = quoteHref(planId, version.id, against?.id ?? null, format);
        return (
          <div
            key={format}
            className="bg-sheet shadow-card grid grid-cols-[3rem_1fr_1fr] items-center gap-1.5 rounded-xl p-2.5"
          >
            <span className="pl-1 text-[0.8125rem] font-semibold">{title}</span>
            <Button asChild variant="outline" className="min-h-11 px-2 text-sm">
              <a
                href={href}
                target={format === "pdf" ? "_blank" : undefined}
                aria-label={`${format === "pdf" ? "Abrir" : "Descargar"} la cotización en ${title}`}
              >
                {format === "pdf" ? "Abrir" : "Descargar"}
              </a>
            </Button>
            <ShareButton
              href={href}
              label={`Compartir la cotización de ${name} en ${title}`}
              type={QUOTE_TYPES[format]}
              fresh
            />
          </div>
        );
      })}
    </section>
  );
}

/** Formulario normal: la dirección queda con las versiones elegidas y se puede guardar. */
function Versions({ view: { version, against, versions }, now }: { view: QuoteView; now: Date }) {
  const options = (list: QuoteView["versions"]) =>
    list.map(({ id, seq, at }) => (
      <option key={id} value={id}>
        Versión {seq} · {when(at, now)}
      </option>
    ));
  const field =
    "border-input bg-sheet focus-visible:outline-ring mt-1 block min-h-11 w-full rounded-lg border px-2.5 text-base focus-visible:outline-3";
  return (
    <form
      // Al cambiar de versión los campos parten de lo que se está viendo.
      key={`${version.id}|${against?.id ?? ""}`}
      method="get"
      className="bg-sheet shadow-card flex flex-wrap items-end gap-3 rounded-xl p-3.5"
    >
      <label className="min-w-0 flex-1 basis-44 text-[0.8125rem] font-medium">
        Ver
        <select name="version" defaultValue={version.id} className={field}>
          {options(versions)}
        </select>
      </label>
      <label className="min-w-0 flex-1 basis-44 text-[0.8125rem] font-medium">
        Comparar con
        <select name="contra" defaultValue={against?.id} className={field}>
          {options(versions.slice(1))}
        </select>
      </label>
      <Button type="submit" variant="outline" className="min-h-11 px-4 text-sm">
        Ver cambios
      </Button>
    </form>
  );
}
