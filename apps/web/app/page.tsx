import { redirect } from "next/navigation";

import { accessRedirect, HOME_PATH } from "../lib/auth/access";
import { getAccess } from "../lib/auth/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { hasUser, member } = await getAccess();
  redirect(accessRedirect({ hasUser, hasMembership: member !== null }) ?? HOME_PATH);
}
