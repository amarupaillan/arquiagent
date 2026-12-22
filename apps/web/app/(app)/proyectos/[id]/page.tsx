import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { CAN_EDIT_BACKGROUND, requireMember } from "../../../../lib/auth/session";
import { backgroundLabel, calibrationLabel, PHASE_LABELS } from "../../../../lib/projects/labels";
import { readProjectSettings } from "../../../../lib/projects/settings";
import { createServerSupabase } from "../../../../lib/supabase/server";

export const metadata = { title: "Proyecto · ArquiAgent" };

type Props = { params: Promise<{ id: string }> };

export default async function ProjectPage({ params }: Props) {
  const { id } = await params;
  const member = await requireMember();
  const supabase = await createServerSupabase();
  const { data: project } = await supabase
    .from("project")
    .select("id, name, client_name, address, phase, settings, trashed_at")
    .eq("id", id)
    .maybeSingle();
  if (!project) notFound();
  if (project.trashed_at) redirect("/papelera");

  const settings = readProjectSettings(project.settings);
  const canEdit = CAN_EDIT_BACKGROUND.includes(member.role);
  const calibration = settings.calibration;
  const background = settings.background;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{project.name}</CardTitle>
        <CardDescription>
          {project.client_name ?? "Sin cliente"} · {project.address ?? "Sin dirección"} ·{" "}
          {PHASE_LABELS[project.phase] ?? project.phase}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Fondo</dt>
            <dd>
              {backgroundLabel(settings)}
              {background ? `: ${background.name}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Escala</dt>
            <dd>
              {calibrationLabel(settings)}
              {calibration && background
                ? ` · 1 ${background.unit} = ${calibration.mmPerUnit.toFixed(2)} mm`
                : ""}
            </dd>
          </div>
        </dl>

        {!background ? (
          <p className="text-muted-foreground text-sm">
            Proyecto en blanco: la escala se define al dibujar el plano.
          </p>
        ) : null}

        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/proyectos/${project.id}/fondo`}>
                {background ? "Cambiar fondo" : "Cargar fondo"}
              </Link>
            </Button>
            {background ? (
              <Button asChild size="sm">
                <Link href={`/proyectos/${project.id}/calibrar`}>
                  {calibration ? "Revisar escala" : "Calibrar escala"}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
