import { redirect } from "next/navigation";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { CAN_EDIT_PROJECTS, requireMember } from "../../../../lib/auth/session";
import { NewProjectForm } from "./new-project-form";

export const metadata = { title: "Nuevo proyecto · ArquiAgent" };

export default async function NewProjectPage() {
  const member = await requireMember();
  if (!CAN_EDIT_PROJECTS.includes(member.role)) redirect("/proyectos");

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Nuevo proyecto</CardTitle>
        <CardDescription>Elija cómo empezar. Puede cambiar el fondo después.</CardDescription>
      </CardHeader>
      <CardContent>
        <NewProjectForm />
      </CardContent>
    </Card>
  );
}
