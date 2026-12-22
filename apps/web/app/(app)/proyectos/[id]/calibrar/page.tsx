import { notFound, redirect } from "next/navigation";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../../../components/ui/card";
import { CAN_EDIT_BACKGROUND, requireMember } from "../../../../../lib/auth/session";
import { readProjectSettings } from "../../../../../lib/projects/settings";
import { createServerSupabase } from "../../../../../lib/supabase/server";
import { Calibrator } from "./calibrator";

export const metadata = { title: "Calibrar escala · ArquiAgent" };

type Props = { params: Promise<{ id: string }> };

export default async function CalibratePage({ params }: Props) {
  const { id } = await params;
  const member = await requireMember();
  if (!CAN_EDIT_BACKGROUND.includes(member.role)) redirect(`/proyectos/${id}`);

  const supabase = await createServerSupabase();
  const { data: project } = await supabase
    .from("project")
    .select("id, name, settings, trashed_at")
    .eq("id", id)
    .maybeSingle();
  if (!project) notFound();
  if (project.trashed_at) redirect("/papelera");

  const settings = readProjectSettings(project.settings);
  if (!settings.background) redirect(`/proyectos/${id}/fondo`);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Calibrar escala · {project.name}</CardTitle>
        <CardDescription>
          Marque dos puntos del fondo cuya distancia real conozca (por ejemplo, el ancho de una
          puerta) e indique esa distancia en milímetros.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Calibrator
          projectId={project.id}
          background={settings.background}
          current={settings.calibration ?? null}
        />
      </CardContent>
    </Card>
  );
}
