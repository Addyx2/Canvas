import Link from "next/link";

import { aultrumIdAvailable } from "@/lib/aultrum-id";
import { signupOpen } from "@/lib/signup";

import { subtleButtonClass } from "@/components/ui";

import { AuthShell, OrDivider } from "../AuthShell";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const AULTRUM_PROBLEMS: Record<string, string> = {
  expired: "That took too long, or it was opened twice. Try again.",
  cancelled: "You stopped before finishing at Aultrum ID, so you weren't signed in.",
  failed: "Aultrum ID couldn't sign you in just now. Try again, or use your password.",
  "no-account": "There's no Elements account for the email on your Aultrum ID. Sign in with your password, or ask your Elements admin for an invite.",
  "no-access": "This account no longer has access. Ask your Elements admin.",
  "invite-ended": "This invite expired or was already used. Ask for a new one.",
  "invite-email": "The email you were invited with already has an account. Sign in to it instead.",
  "in-use": "Your Aultrum ID already signs in to another Elements account. Sign in to that one, or go back to your invite and choose a password.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; verified?: string; aultrum?: string }> }) {
  const { next, reset, verified, aultrum } = await searchParams;
  const [canSignUp, withAultrum] = await Promise.all([signupOpen(), aultrumIdAvailable()]);
  const problem = aultrum ? AULTRUM_PROBLEMS[aultrum] : undefined;
  return (
    <AuthShell>
      <h2 className="font-display text-2xl font-bold tracking-tight text-ink">Sign in to Elements</h2>
      <p className="mt-1 text-sm text-slate-500">Gateway, Peak, your people and your team.</p>
      {verified ? <p role="status" className="mt-6 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Your email is confirmed. Sign in to carry on.</p> : null}
      {reset ? <p role="status" className="mt-6 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Password changed. Sign in with your new password.</p> : null}
      {problem ? <p role="alert" className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{problem}</p> : null}
      <div className="mt-8">
        {withAultrum ? (
          <>
            {/* A plain link: this leaves for id.aultrum.co.uk, so it must not be prefetched. */}
            <a href={`/api/auth/aultrum/start${next ? `?${new URLSearchParams({ next })}` : ""}`} className={`${subtleButtonClass} w-full py-2.5`}>Sign in with Aultrum ID</a>
            <OrDivider />
          </>
        ) : null}
        <LoginForm next={next} />
      </div>
      <div className="mt-8 space-y-2 text-center text-sm text-slate-500">
        {canSignUp ? (
          <p>
            New to Elements? <Link href="/signup" className="font-semibold text-brand-700 hover:text-brand-800">Create your organisation</Link>
          </p>
        ) : null}
        <p>
          <a href="https://aultrum.co.uk/elements" className="hover:text-slate-800">What is Aultrum Elements?</a>
        </p>
      </div>
    </AuthShell>
  );
}
