import type { User } from "@prisma/client";

import { reportMembership } from "./aultrum-id";
import { homeFor, setSessionCookie } from "./auth";
import { prisma } from "./db";
import { later } from "./gateway/later";
import { recordSignIn } from "./sign-in";
import { safeNextPath } from "./utils";

/** Signs someone in after Aultrum ID, and gives back where they go. `summary` is null when joining was already recorded. */
export async function finishAultrumSignIn(user: User, sub: string, summary: string | null, next: string | null): Promise<string> {
  const signedIn = summary ? await recordSignIn(user, summary, sub) : user;
  await setSessionCookie(signedIn);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { id: true, name: true } });
  later(() => reportMembership(sub, org, user.role));
  return user.role === "CARER" ? homeFor(user.role) : (safeNextPath(next) ?? homeFor(user.role));
}
