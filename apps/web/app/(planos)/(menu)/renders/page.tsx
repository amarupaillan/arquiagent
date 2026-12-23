import type { Metadata } from "next";
import Link from "next/link";

import { LinkButton, PageHead } from "../../../../components/menu/parts";
import { PhotoTile } from "../../../../components/renders/photo-tile";
import { OpenRenders } from "../../../../components/renders/open-renders";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { photoStore } from "../../../../lib/photos/store";
import { byLastChange } from "../../../../lib/plans/home";
import { myPlans } from "../../../../lib/plans/mine";
import { renderDesk } from "../../../../lib/renders/desk";

export const metadata: Metadata = { title: "Renders" };

interface Props {
  searchParams: Promise<{ plano?: string | string[]; ver?: string | string[] }>;
}

/** Cada una pesa cerca de 1 MB: se muestran de a pocas. */
const PAGE = 24;

export default async function RendersPage({ searchParams }: Props) {
  const member = await requireMember();
  if (!CAN_DRAW.includes(member.role)) {
    return (
      <>
        <PageHead title="Renders" />
        <Empty title="Su cuenta no ve los renders">
          Su cuenta puede ver los planos, pero no las fotos que se sacan de ellos.
        </Empty>
      </>
    );
  }
  const store = photoStore();
  if (!store) {
    return (
      <>
        <PageHead title="Renders" />
        <Empty title="No hay dónde guardar fotos">
          Este servidor no tiene una carpeta para las fotos. Avísele a Amaru.
        </Empty>
      </>
    );
  }
  const query = await searchParams;
  const plans = byLastChange(await myPlans());
  const only = plans.find((plan) => plan.id === query.plano);
  const max = Math.min(Math.max(Number(query.ver) || PAGE, PAGE), 2_000);
  const all = await store.recent(
    member.orgId,
    plans.map((plan) => plan.id),
    only ? 0 : max,
  );
  const { photos } = only ? await store.recent(member.orgId, [only.id], max) : all;
  const withPhotos = plans.filter((plan) => all.counts.has(plan.id));
  const total = only
    ? (all.counts.get(only.id) ?? 0)
    : [...all.counts.values()].reduce((sum, count) => sum + count, 0);
  const more = new URLSearchParams({ ...(only ? { plano: only.id } : {}), ver: `${max + PAGE}` });
  const now = new Date();
  const open =
    (await renderDesk()?.open(
      member.orgId,
      (only ? [only] : plans).map((plan) => plan.id),
    )) ?? [];
  return (
    <>
      <PageHead
        title="Renders"
        {...(total > 0
          ? { text: total === 1 ? "1 foto guardada" : `${total} fotos guardadas` }
          : {})}
      />
      {withPhotos.length > 1 || only ? (
        <nav aria-label="Ver por plano" className="mb-4 flex flex-wrap gap-1.5">
          <Filter href="/renders" on={!only}>
            Todos
          </Filter>
          {withPhotos.map((plan) => (
            <Filter key={plan.id} href={`/renders?plano=${plan.id}`} on={plan.id === only?.id}>
              {`${plan.name} (${all.counts.get(plan.id) ?? 0})`}
            </Filter>
          ))}
        </nav>
      ) : null}
      {open.length > 0 ? (
        <OpenRenders
          renders={open.map(({ planId, job }) => ({
            planId,
            job,
            name: plans.find((plan) => plan.id === planId)?.name ?? "",
          }))}
        />
      ) : null}
      {photos.length === 0 ? (
        <Empty
          title={only ? "Este plano todavía no tiene fotos" : "Todavía no hay fotos"}
          action={
            <LinkButton href={only ? `/planos/${only.id}` : "/planos"} icon="folder">
              {only ? "Abrir el plano" : "Ver mis planos"}
            </LinkButton>
          }
        >
          Abra un plano, pase a Render y toque Render realista. Cada foto queda guardada aquí con el
          plano y la maqueta de los que salió.
        </Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3">
          {photos.map(({ planId, photo }) => {
            const plan = plans.find((item) => item.id === planId);
            return plan ? (
              <li key={photo.id}>
                <PhotoTile
                  planId={planId}
                  planName={plan.name}
                  photo={photo}
                  version={plan.version}
                  now={now}
                />
              </li>
            ) : null;
          })}
        </ul>
      )}
      {total > max ? (
        <div className="pt-5 text-center">
          <Link
            href={`/renders?${more}`}
            scroll={false}
            className="border-input bg-sheet hover:bg-paper-deep inline-flex min-h-11 items-center rounded-lg border px-4 font-medium"
          >
            Ver más
          </Link>
        </div>
      ) : null}
    </>
  );
}

function Filter({ href, on, children }: { href: string; on: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`inline-flex min-h-11 max-w-full items-center rounded-lg px-3.5 font-medium ${
        on ? "bg-ink text-white" : "bg-sheet shadow-card hover:bg-paper-deep"
      }`}
    >
      <span className="truncate">{children}</span>
    </Link>
  );
}

function Empty({
  title,
  action = null,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: string;
}) {
  return (
    <div className="bg-sheet shadow-card flex flex-col items-start gap-3 rounded-xl p-6">
      <h2 className="text-[1.0625rem] font-semibold">{title}</h2>
      <p className="max-w-prose">{children}</p>
      {action}
    </div>
  );
}
