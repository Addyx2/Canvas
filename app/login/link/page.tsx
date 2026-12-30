import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { LINK_COOKIE, openCookie, type AultrumIdentity } from "@/lib/aultrum-id";

import { AuthShell } from "../../AuthShell";
import { LinkForm } from "./LinkForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Link your Aultrum ID" };

export default async function LinkPage() {
  const pending = await openCookie<AultrumIdentity>("aid-link", (await cookies()).get(LINK_COOKIE)?.value);
  if (!pending) redirect("/login?aultrum=expired");
  return (
    <AuthShell>
      <h2 className="font-display text-2xl font-bold tracking-tight text-ink">Link your Aultrum ID</h2>
      <p className="mt-1 text-sm text-slate-500">You already have an Elements account for {pending.email}. Enter its password once, and Aultrum ID will sign you straight in from then on.</p>
      <div className="mt-8"><LinkForm /></div>
      <p className="mt-8 text-center text-sm text-slate-500">
        <Link href="/forgot" className="font-semibold text-brand-700 hover:text-brand-800">Forgot password?</Link>
      </p>
    </AuthShell>
  );
}
