import type { Metadata } from "next";

import { LearnedList } from "../../../components/plan/learned-list";
import { PageHeader } from "../../../components/plan/page-header";
import { CAN_DRAW } from "../../../lib/auth/roles";
import { requireMember } from "../../../lib/auth/session";
import { listLearned } from "../../../lib/plans/store";
import { createServerSupabase } from "../../../lib/supabase/server";
import { forget, remember } from "./actions";

export const metadata: Metadata = { title: "Lo que aprendí" };

export default async function LearnedPage() {
  const member = await requireMember();
  const notes = await listLearned(await createServerSupabase());
  return (
    <>
      <PageHeader current="aprendido" />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 lg:px-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Lo que aprendí de usted</h1>
          <p className="text-ink-soft">
            Leo esto antes de cada croquis: sus palabras, sus símbolos y sus costumbres.
          </p>
        </div>
        <LearnedList
          notes={notes}
          canEdit={CAN_DRAW.includes(member.role)}
          remember={remember}
          forget={forget}
        />
      </main>
    </>
  );
}
