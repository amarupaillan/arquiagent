import { ExportButton } from "../../../../../../components/export-button";
import { supabaseConfig } from "../../../../../../lib/exports/supabase-config";

// Vive bajo /proyectos/[id] (W11): Next no acepta otro nombre para el mismo segmento dinámico,
// y el grupo (app) exige sesión antes de mostrar la revisión.
export default async function RevisionPage(props: {
  params: Promise<{ id: string; revisionId: string }>;
}) {
  const { id: projectId, revisionId } = await props.params;
  const { url, anonKey } = supabaseConfig();
  return (
    <main>
      <h1>Revisión del plano</h1>
      <ExportButton
        projectId={projectId}
        revisionId={revisionId}
        supabaseUrl={url}
        supabaseAnonKey={anonKey}
      />
    </main>
  );
}
