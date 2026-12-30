"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { LINK_COOKIE, openCookie, type AultrumIdentity } from "@/lib/aultrum-id";
import { finishAultrumSignIn } from "@/lib/aultrum-session";
import { prisma } from "@/lib/db";
import { allow, clientIp, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { passwordProblem } from "@/lib/sign-in";

export interface LinkState {
  error?: string;
}

/** Proves the account is theirs, with the same limits as signing in: anyone can give Aultrum ID any email. */
export async function linkAction(_prev: LinkState, formData: FormData): Promise<LinkState> {
  const jar = await cookies();
  const pending = await openCookie<AultrumIdentity & { next: string | null }>("aid-link", jar.get(LINK_COOKIE)?.value);
  if (!pending) redirect("/login?aultrum=expired");
  if (!(await allow(`login:${await clientIp()}`, LIMITS.login))) return { error: TOO_MANY };
  const user = await prisma.user.findUnique({ where: { email: pending.email } });
  if (!user) redirect("/login?aultrum=no-account");
  const problem = await passwordProblem(user, String(formData.get("password") ?? ""));
  if (problem) return { error: problem === "Incorrect email or password" ? "Incorrect password" : problem };
  // Linked to another account in the meantime, in another tab.
  const taken = await prisma.user.findUnique({ where: { aultrumSub: pending.sub }, select: { id: true } });
  if (taken && taken.id !== user.id) redirect("/login?aultrum=in-use");
  const home = await finishAultrumSignIn(user, pending.sub, "Linked Aultrum ID and signed in", pending.next);
  jar.delete({ name: LINK_COOKIE, path: "/login" });
  redirect(home);
}
