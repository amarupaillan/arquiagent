import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "../../../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { backgroundLabel, calibrationLabel, PHASE_LABELS } from "../../../../lib/projects/labels";
import { readProjectSettings } from "../../../../lib/projects/settings";
import { createServerSupabase } from "../../../../lib/supabase/server";

export const metadata = { title: "Administración · Proyectos" };

export default async function AdminProjectsPage() {
  const supabase = await createServerSupabase();
  const { data: projects, error } = await supabase
    .from("project")
    .select("id, name, client_name, phase, settings, created_at")
    .is("trashed_at", null)
    .order("created_at", { ascending: false });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Proyectos</CardTitle>
      </CardHeader>
      <CardContent>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            No pudimos cargar los proyectos.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead>Fondo</TableHead>
                <TableHead>Escala</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(projects ?? []).map((project) => {
                const settings = readProjectSettings(project.settings);
                return (
                  <TableRow key={project.id}>
                    <TableCell>
                      <Link
                        className="underline underline-offset-4"
                        href={`/proyectos/${project.id}`}
                      >
                        {project.name}
                      </Link>
                    </TableCell>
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
