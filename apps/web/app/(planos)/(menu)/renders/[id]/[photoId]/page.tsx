import { planDrawing } from "@arquiagent/plan-core";
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";

import { BackLink } from "../../../../../../components/menu/back-link";
import { LinkButton, MoreLink, PageHead, Panel } from "../../../../../../components/menu/parts";
import { planExtras } from "../../../../../../components/plan/extras";
import { planFrame, PlanView } from "../../../../../../components/plan/plan-view";
import { PhotoSides } from "../../../../../../components/renders/photo-sides";
import { photoUrl } from "../../../../../../components/scene/photos";
import { Button } from "../../../../../../components/ui/button";
import { CAN_DRAW } from "../../../../../../lib/auth/roles";
import { requireMember } from "../../../../../../lib/auth/session";
import { finishesIn } from "../../../../../../lib/photos/finishes";
import { type OpenPhoto, photoStore } from "../../../../../../lib/photos/store";
import { myPlans } from "../../../../../../lib/plans/mine";
import { when } from "../../../../../../lib/plans/when";

interface Props {
  params: Promise<{ id: string; photoId: string }>;
}

export const metadata: Metadata = { title: "Render" };

export default async function RenderPage({ params }: Props) {
  const member = await requireMember();
  const { id, photoId } = await params;
  // Solo planos de su lista: así no se abre una foto de otra organización ni de uno en la papelera.
  const plan = CAN_DRAW.includes(member.role)
    ? (await myPlans()).find((item) => item.id === id)
    : undefined;
  const found =
    plan && (await photoStore()?.open({ orgId: member.orgId, planId: plan.id }, photoId));
  if (!plan || !found) notFound();

  const { photo, plan: doc, scene } = found;
  const finishes = doc && scene ? finishesIn(doc, scene) : [];
  const url = photoUrl(plan.id, photo.id);
  const facts: Array<[string, string]> = [
    ["Sacada", when(photo.at, new Date())],
    ["Plano", `Versión ${photo.version}`],
    ["Lente", `${Math.round(photo.camera.lens)} mm`],
    ["Tamaño", `${photo.width} × ${photo.height}`],
    ["Calidad", photo.samples === 0 ? "Rápida" : "Buena"],
  ];
  return (
    <>
      <BackLink href="/renders">Renders</BackLink>
      <PageHead title={plan.name} text={`Render de la versión ${photo.version}`}>
        <Button asChild variant="outline" size="touch">
          <a href={url} download={`render-version-${photo.version}.jpg`}>
            Descargar
          </a>
        </Button>
        <LinkButton href={`/planos/${plan.id}`} icon="folder">
          Abrir el plano
        </LinkButton>
      </PageHead>
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)]">
        <PhotoSides
          photo={
            <Image
              src={url}
              alt={`Render de ${plan.name}, versión ${photo.version}`}
              unoptimized
              priority
              width={photo.width}
              height={photo.height}
              className="h-auto w-full"
            />
          }
          drawing={doc ? <Drawing doc={doc} name={plan.name} /> : null}
          model={doc && scene ? { plan: doc, scene } : null}
        />
        <div className="grid min-w-0 gap-3.5">
          <Panel title="De dónde salió">
            {photo.version < plan.version ? (
              <p className="text-doubt px-3.5 pb-2.5">
                El plano cambió después de esta foto: ahora va en la versión {plan.version}.
              </p>
            ) : null}
            <Facts rows={facts} />
            <p className="text-ink-soft border-line/70 border-t px-3.5 py-2.5 text-[0.8125rem]">
              La luz y la vista de afuera son de muestra.
            </p>
          </Panel>
          {finishes.length > 0 ? (
            <Panel title="Terminaciones">
              <Facts rows={finishes.map(({ where, what }) => [where, what])} />
            </Panel>
          ) : null}
          <div className="bg-sheet shadow-card rounded-xl px-1 py-0.5">
            <MoreLink href={`/renders?plano=${plan.id}`}>Todas las fotos de este plano</MoreLink>
          </div>
        </div>
      </div>
    </>
  );
}

function Facts({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className="px-3.5 pb-2.5">
      {rows.map(([name, value]) => (
        <div key={`${name} ${value}`} className="flex items-baseline justify-between gap-3 py-0.5">
          <dt className="text-ink-soft">{name}</dt>
          <dd className="text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** El plano que quedó guardado con la foto, no el de ahora. */
function Drawing({ doc, name }: { doc: NonNullable<OpenPhoto["plan"]>; name: string }) {
  const drawing = planDrawing(doc);
  const minText = (drawing.bounds.max_x - drawing.bounds.min_x) / 45;
  const frame = planFrame(drawing, minText);
  return (
    <PlanView
      drawing={drawing}
      label={`Plano de ${name} el día de la foto`}
      minTextMm={minText}
      frame={frame}
      extras={planExtras(doc, drawing, frame, minText)}
      className="h-auto max-h-[70dvh] w-full"
    />
  );
}
