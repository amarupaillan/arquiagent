import { NextResponse, type NextRequest } from "next/server";

import { createServerSupabase } from "../../../lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  // Solo este equipo: sin `scope`, cerrar en el iPad también cerraría la sesión en los demás.
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.redirect(new URL("/ingresar", request.nextUrl.origin), { status: 303 });
}
