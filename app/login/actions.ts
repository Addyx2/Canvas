"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { homeFor, requireSignedIn, setSessionCookie, verifyPassword } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { allow, clientIp, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { passwordProblem, recordSignIn } from "@/lib/sign-in";
import { safeNextPath } from "@/lib/utils";
import { loginSchema } from "@/lib/validation";

export interface LoginState {
  error?: string;
  /** Echoed back so the form keeps it after a failed attempt. */
  email?: string;
}

// Compared against for unknown emails, so timing doesn't reveal which accounts exist.
const DUMMY_HASH = "$2a$10$CwTycUXWue0Thq9StjUM0uJ8.wjv1yUuRcIKAv8nh9Z3jO0Hn0V3K";

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const fail = (error: string): LoginState => ({ error, email });
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check your details and try again");
  if (!(await allow(`login:${await clientIp()}`, LIMITS.login))) return fail(TOO_MANY);

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user) {
    await verifyPassword(parsed.data.password, DUMMY_HASH);
    return fail("Incorrect email or password");
  }

  const problem = await passwordProblem(user, parsed.data.password);
  if (problem) return fail(problem);

  await recordSignIn(user, "Signed in");
  await setSessionCookie(user);
  if (!user.emailVerified) redirect("/verify-email");
  redirect(user.role === "CARER" ? homeFor(user.role) : (safeNextPath(String(formData.get("next") ?? "")) ?? homeFor(user.role)));
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export async function logoutEverywhereAction(): Promise<void> {
  const user = await requireSignedIn();
  await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
  await recordAudit(user, { action: "auth.logout_all", summary: "Signed out of all devices" });
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
