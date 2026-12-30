"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { aultrumIdAvailable, CALLBACK_PATH, cookieOptions, newSignIn, sealCookie, STATE_COOKIE } from "@/lib/aultrum-id";
import { homeFor, setSessionCookie } from "@/lib/auth";
import { hashSecret } from "@/lib/credentials";
import { prisma } from "@/lib/db";
import { allow, clientIp, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { acceptInvite, inviteOpen } from "@/lib/sign-in";

export interface AcceptState {
  error?: string;
}

const passwordSchema = z.string().min(10, "Use at least 10 characters");

export async function acceptInviteAction(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  const token = String(formData.get("token") ?? "");
  const parsed = passwordSchema.safeParse(String(formData.get("password") ?? ""));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (!(await allow(`token:${await clientIp()}`, LIMITS.tokenUse))) return { error: TOO_MANY };

  const invite = await prisma.invite.findUnique({ where: { tokenHash: hashSecret(token) } });
  if (!inviteOpen(invite)) return { error: "This invite has expired or was already used. Ask for a new one." };
  if (await prisma.user.findUnique({ where: { email: invite.email } })) return { error: "Someone already signs in with this email. Sign in instead." };

  const user = await acceptInvite(invite, { password: parsed.data });
  if (!user) return { error: "This invite was already used." };
  await setSessionCookie(user);
  redirect(homeFor(user.role));
}

/** Joins with an Aultrum ID instead of a password. The invite is used when they come back signed in. */
export async function acceptWithAultrumAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  if (!(await aultrumIdAvailable())) redirect("/login?aultrum=failed");
  const { pending, url } = newSignIn({ invite: hashSecret(token) });
  (await cookies()).set(STATE_COOKIE, await sealCookie("aid-state", pending), cookieOptions(CALLBACK_PATH));
  redirect(url);
}
