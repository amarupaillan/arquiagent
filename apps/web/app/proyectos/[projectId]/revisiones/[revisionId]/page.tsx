import { ExportButton } from "../../../../../components/export-button";
import { supabaseConfig } from "../../../../../lib/exports/supabase-config";

export default async function RevisionPage(props: {
  params: Promise<{ projectId: string; revisionId: string }>;
}) {
  const { projectId, revisionId } = await props.params;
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
