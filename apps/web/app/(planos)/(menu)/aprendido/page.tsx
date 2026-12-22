import type { Metadata } from "next";

import { PageHead } from "../../../../components/menu/parts";
import { LearnedList } from "../../../../components/plan/learned-list";
import { CAN_DRAW } from "../../../../lib/auth/roles";
import { requireMember } from "../../../../lib/auth/session";
import { listLearned } from "../../../../lib/plans/store";
import { createServerSupabase } from "../../../../lib/supabase/server";
import { forget, remember } from "../../aprendido/actions";

export const metadata: Metadata = { title: "Lo que aprendí" };

export default async function LearnedPage() {
  const member = await requireMember();
  const notes = await listLearned(await createServerSupabase(), member.orgId);
  return (
    <div className="max-w-3xl">
      <PageHead
        title="Lo que aprendí de usted"
        text="Leo esto antes de cada croquis: sus palabras, sus símbolos y sus costumbres."
      />
      <LearnedList
        notes={notes}
        canEdit={CAN_DRAW.includes(member.role)}
        remember={remember}
        forget={forget}
      />
    </div>
  );
}
