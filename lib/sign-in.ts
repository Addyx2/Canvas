import { randomBytes } from "node:crypto";

import type { Invite, User } from "@prisma/client";

import { recordAudit } from "./audit";
import type { AultrumIdentity } from "./aultrum-id";
import { hashPassword, verifyPassword } from "./auth";
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS } from "./constants";
import { prisma } from "./db";

// What every way of signing in shares: a password, an invite, or Aultrum ID.

/** Removing a carer from People locks their sign-in past this date. Nothing they do themselves may undo it. */
const REMOVED_LOCK = new Date("2100-01-01");
export const isRemoved = (user: Pick<User, "lockedUntil">) => !!user.lockedUntil && user.lockedUntil > REMOVED_LOCK;

/** Checks a password, locking the account after too many wrong ones. Gives back what to tell them, or null when it's right. */
export async function passwordProblem(user: User, password: string): Promise<string | null> {
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    if (isRemoved(user)) return "This account no longer has access.";
    const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
    return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  if (await verifyPassword(password, user.passwordHash)) return null;
  const failed = user.failedLoginCount + 1;
  const lock = failed >= MAX_FAILED_LOGINS;
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null },
  });
  if (lock) await recordAudit(user, { action: "auth.locked", summary: `Sign-in locked after ${MAX_FAILED_LOGINS} failed attempts` });
  return "Incorrect email or password";
}

/** Notes a sign-in, and links the Aultrum ID it was made with. Only for someone who has already proved who they are. */
export async function recordSignIn(user: User, summary: string, aultrumSub?: string): Promise<User> {
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null, ...(aultrumSub ? { aultrumSub } : {}) },
  });
  await recordAudit(updated, { action: "auth.login", summary });
  return updated;
}

export const inviteOpen = <T extends Invite>(invite: T | null): invite is T => !!invite && !invite.acceptedAt && invite.expiresAt > new Date();

/** Makes the invited person's account. Whoever holds the emailed link is the person invited. */
export async function acceptInvite(invite: Invite, how: { password: string } | { aultrumSub: string }): Promise<User | null> {
  // With Aultrum ID there's no password to know; "Forgot password?" sets one if they ever want it.
  const passwordHash = await hashPassword("password" in how ? how.password : randomBytes(32).toString("base64url"));
  const user = await prisma.$transaction(async (tx) => {
    // Claiming the invite first means a link opened twice only creates one account.
    const claimed = await tx.invite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
    if (claimed.count === 0) return null;
    return tx.user.create({
      data: {
        organizationId: invite.organizationId,
        email: invite.email,
        name: invite.name,
        passwordHash,
        role: invite.role,
        personId: invite.personId,
        lastLoginAt: new Date(),
        ...("aultrumSub" in how ? { aultrumSub: how.aultrumSub } : {}),
      },
    });
  });
  if (user) await recordAudit(user, { action: "team.joined", summary: `${user.name} accepted their invite${"aultrumSub" in how ? " with Aultrum ID" : ""}` });
  return user;
}

export type AultrumProblem = "no-account" | "no-access" | "invite-ended" | "invite-email" | "in-use";
export type AultrumOutcome =
  | { user: User; joined?: boolean }
  /** They have an account with a password: they confirm it once, as an email address proves nothing. */
  | { confirm: true }
  | { problem: AultrumProblem };

/** Who someone back from Aultrum ID is here. */
export async function whoIs(identity: AultrumIdentity, inviteHash: string | null): Promise<AultrumOutcome> {
  const linked = await prisma.user.findUnique({ where: { aultrumSub: identity.sub } });
  if (inviteHash) {
    const invite = await prisma.invite.findUnique({ where: { tokenHash: inviteHash } });
    if (!inviteOpen(invite)) return { problem: "invite-ended" };
    if (linked) return { problem: "in-use" };
    if (await prisma.user.findUnique({ where: { email: invite.email } })) return { problem: "invite-email" };
    const user = await acceptInvite(invite, { aultrumSub: identity.sub });
    return user ? { user, joined: true } : { problem: "invite-ended" };
  }
  if (linked) return isRemoved(linked) ? { problem: "no-access" } : { user: linked };
  const user = await prisma.user.findUnique({ where: { email: identity.email } });
  if (!user) return { problem: "no-account" };
  return isRemoved(user) ? { problem: "no-access" } : { confirm: true };
}
