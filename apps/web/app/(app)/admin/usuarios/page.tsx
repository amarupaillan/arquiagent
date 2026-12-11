import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { requireRole } from "../../../../lib/auth/session";
import { ROLE_LABELS, type InviteRole } from "../../../../lib/projects/forms";
import { createAdminSupabase } from "../../../../lib/supabase/admin";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { InviteForm } from "./invite-form";
import { RoleForm } from "./role-form";

export const metadata = { title: "Administración · Usuarios" };

export default async function AdminUsersPage() {
  // La página usa service_role (listUsers): exige admin aquí, no solo en el layout.
  const me = await requireRole(["admin"]);
  const supabase = await createServerSupabase();
  const { data: memberships } = await supabase
    .from("membership")
    .select("user_id, role, display_name")
    .eq("org_id", me.orgId);

  // Correos: solo del lado del servidor, con service_role, y solo para los miembros de esta organización.
  const admin = createAdminSupabase();
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emails = new Map((list?.users ?? []).map((user) => [user.id, user.email ?? "—"]));

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Invitar usuario</CardTitle>
          <CardDescription>
            Se envía un correo para que la persona cree su contraseña. No hay registro abierto.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InviteForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Miembros</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Correo</TableHead>
                <TableHead>Nombre</TableHead>
                <TableHead>Rol</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(memberships ?? []).map((row) => (
                <TableRow key={row.user_id}>
                  <TableCell>{emails.get(row.user_id) ?? "—"}</TableCell>
                  <TableCell>{row.display_name ?? "—"}</TableCell>
                  <TableCell>
                    {me?.userId === row.user_id ? (
                      (ROLE_LABELS[row.role as InviteRole] ?? row.role)
                    ) : (
                      <RoleForm userId={row.user_id} current={row.role as InviteRole} />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
