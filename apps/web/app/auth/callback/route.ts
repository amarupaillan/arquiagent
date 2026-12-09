import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import { safeNext } from "../../../lib/safe-next";
import { createServerSupabase } from "../../../lib/supabase/server";

const OTP_TYPES: readonly EmailOtpType[] = [
  "recovery",
  "invite",
  "signup",
  "email",
  "email_change",
  "magiclink",
];

/** Cierra el enlace de correo (PKCE con ?code= o ?token_hash=&type=) y abre una sesión. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNext(searchParams.get("next"), "/proyectos");
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const supabase = await createServerSupabase();
  let ok = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    ok = !error;
  }

  if (!ok) {
    return NextResponse.redirect(new URL("/ingresar?error=enlace", origin));
  }
  return NextResponse.redirect(new URL(next, origin));
}
