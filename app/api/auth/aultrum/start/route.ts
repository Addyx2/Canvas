import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { aultrumIdAvailable, CALLBACK_PATH, cookieOptions, newSignIn, sealCookie, STATE_COOKIE } from "@/lib/aultrum-id";
import { appUrl, safeNextPath } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** "Sign in with Aultrum ID", and where Aultrum Workspace's Open button lands. */
export async function GET(request: Request) {
  if (!(await aultrumIdAvailable())) return NextResponse.redirect(appUrl("/login?aultrum=failed"));
  const { pending, url } = newSignIn({ next: safeNextPath(new URL(request.url).searchParams.get("next")) });
  (await cookies()).set(STATE_COOKIE, await sealCookie("aid-state", pending), cookieOptions(CALLBACK_PATH));
  return NextResponse.redirect(url);
}
