import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Button } from "../../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../../../components/ui/card";
import { CAN_EDIT_BACKGROUND, requireMember } from "../../../../../lib/auth/session";
import { createServerSupabase } from "../../../../../lib/supabase/server";
import { BackgroundUploadForm } from "./background-upload-form";

export const metadata = { title: "Fondo del proyecto · ArquiAgent" };

type Props = { params: Promise<{ id: string }> };

export default async function BackgroundPage({ params }: Props) {
  const { id } = await params;
  const member = await requireMember();
  if (!CAN_EDIT_BACKGROUND.includes(member.role)) redirect(`/proyectos/${id}`);

  const supabase = await createServerSupabase();
  const { data: project } = await supabase
    .from("project")
    .select("id, name, trashed_at")
    .eq("id", id)
    .maybeSingle();
  if (!project) notFound();
  if (project.trashed_at) redirect("/papelera");

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Fondo de {project.name}</CardTitle>
        <CardDescription>
          Imagen (PNG, JPG o WEBP) o PDF, de hasta 50 MB. Se guarda en el bucket privado de fuentes.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <BackgroundUploadForm projectId={project.id} />
        <Button asChild variant="ghost" size="sm" className="justify-self-start">
          <Link href={`/proyectos/${project.id}`}>Volver al proyecto</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
