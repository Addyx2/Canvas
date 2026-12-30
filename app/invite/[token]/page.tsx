import Link from "next/link";

import { subtleButtonClass } from "@/components/ui";
import { aultrumIdAvailable } from "@/lib/aultrum-id";
import { hashSecret } from "@/lib/credentials";
import { prisma } from "@/lib/db";
import { inviteOpen } from "@/lib/sign-in";

import { AuthShell, OrDivider } from "../../AuthShell";
import { AcceptForm } from "./AcceptForm";
import { acceptWithAultrumAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join your team" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await prisma.invite.findUnique({ where: { tokenHash: hashSecret(token) }, include: { organization: true } });
  const valid = inviteOpen(invite);
  const withAultrum = valid && (await aultrumIdAvailable());
  return (
    <AuthShell>
      {valid ? (
        <>
          <h2 className="font-display text-2xl font-bold tracking-tight text-ink">Join {invite.organization.name}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {invite.invitedBy} invited you, {invite.name.split(" ")[0]}.{" "}
            {invite.role === "CARER" ? "You'll see your Peak Chorals and can ask for rewards." : "You'll run Gateway and Peak with your team."}
          </p>
          <div className="mt-8">
            {withAultrum ? (
              <>
                <form action={acceptWithAultrumAction}>
                  <input type="hidden" name="token" value={token} />
                  <button type="submit" className={`${subtleButtonClass} w-full py-2.5`}>Join with Aultrum ID</button>
                </form>
                <OrDivider />
              </>
            ) : null}
            <AcceptForm token={token} email={invite.email} />
          </div>
        </>
      ) : (
        <>
          <h2 className="font-display text-2xl font-bold tracking-tight text-ink">This invite has ended</h2>
          <p className="mt-3 text-sm text-slate-600">It expired or was already used. Ask whoever invited you for a new link.</p>
        </>
      )}
      <p className="mt-8 text-center text-sm text-slate-500">
        Already have an account? <Link href="/login" className="font-semibold text-brand-700 hover:text-brand-800">Sign in</Link>
      </p>
    </AuthShell>
  );
}
