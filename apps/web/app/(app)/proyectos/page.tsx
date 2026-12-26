import Link from "next/link";

import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../components/ui/table";
import { CAN_EDIT_PROJECTS, requireMember } from "../../../lib/auth/session";
import { backgroundLabel, calibrationLabel, PHASE_LABELS } from "../../../lib/projects/labels";
import { readProjectSettings } from "../../../lib/projects/settings";
import { createServerSupabase } from "../../../lib/supabase/server";

export const metadata = { title: "Planos (operador) · ArquiAgent" };

export default async function ProjectsPage() {
  const member = await requireMember();
  const supabase = await createServerSupabase();
  const { data: projects, error } = await supabase
    .from("project")
    .select("id, name, client_name, phase, settings, created_at")
    .is("trashed_at", null)
    .order("created_at", { ascending: false });

  const canCreate = CAN_EDIT_PROJECTS.includes(member.role);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Planos (operador)</CardTitle>
        {canCreate ? (
          <Button asChild size="sm">
            <Link href="/proyectos/nuevo">Nuevo plano</Link>
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            No pudimos cargar los planos. Revise la conexión y vuelva a cargar la página.
          </p>
        ) : !projects || projects.length === 0 ? (
          <p className="text-muted-foreground text-sm">Todavía no hay planos.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead>Fondo</TableHead>
                <TableHead>Escala</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((project) => {
                const settings = readProjectSettings(project.settings);
                return (
                  <TableRow key={project.id}>
                    <TableCell>
                      <Link
                        className="font-medium underline underline-offset-4"
                        href={`/proyectos/${project.id}`}
                      >
                        {project.name}
                      </Link>
                    </TableCell>
                    <TableCell>{project.client_name ?? "—"}</TableCell>
                    <TableCell>{PHASE_LABELS[project.phase] ?? project.phase}</TableCell>
                    <TableCell>{backgroundLabel(settings)}</TableCell>
                    <TableCell>{calibrationLabel(settings)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
