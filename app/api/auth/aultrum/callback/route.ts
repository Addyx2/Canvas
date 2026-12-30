import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { CALLBACK_PATH, completeSignIn, cookieOptions, LINK_COOKIE, openCookie, sealCookie, STATE_COOKIE, type PendingSignIn } from "@/lib/aultrum-id";
import { finishAultrumSignIn } from "@/lib/aultrum-session";
import { whoIs } from "@/lib/sign-in";
import { appUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

const toLogin = (problem: string) => NextResponse.redirect(appUrl(`/login?aultrum=${problem}`));

/** Back from Aultrum ID. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const pending = await openCookie<PendingSignIn>("aid-state", jar.get(STATE_COOKIE)?.value);
  jar.delete({ name: STATE_COOKIE, path: CALLBACK_PATH });
  if (!pending || params.get("state") !== pending.state) return toLogin("expired");
  if (params.get("error")) return toLogin("cancelled");

  try {
    const identity = await completeSignIn(params.get("code") ?? "", pending);
    const who = await whoIs(identity, pending.invite);
    if ("problem" in who) return toLogin(who.problem);
    if ("user" in who) return NextResponse.redirect(appUrl(await finishAultrumSignIn(who.user, identity.sub, who.joined ? null : "Signed in with Aultrum ID", pending.next)));
    jar.set(LINK_COOKIE, await sealCookie("aid-link", { sub: identity.sub, email: identity.email, next: pending.next }), cookieOptions("/login"));
    return NextResponse.redirect(appUrl("/login/link"));
  } catch (error) {
    console.error("aultrum id sign-in failed", error);
    return toLogin("failed");
  }
}
