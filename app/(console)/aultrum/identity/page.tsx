import { redirect } from "next/navigation";

import { Badge, Card, PageHeader, Td, Th } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAultrumStaff } from "@/lib/staff";

import { toggleSharesAultrumIdAction } from "./actions";

export const metadata = { title: "Aultrum ID" };
export const dynamic = "force-dynamic";

export default async function AultrumIdPage() {
  const user = await requireUser();
  if (!(await isAultrumStaff(user))) redirect("/dashboard");
  const platforms = await prisma.platform.findMany({
    where: { revokedAt: null },
    orderBy: [{ sharesAultrumId: "desc" }, { name: "asc" }],
    select: { id: true, name: true, builtIn: true, sharesAultrumId: true, organization: { select: { name: true } } },
  });
  const linked = await prisma.peakMember.count({ where: { aultrumId: { not: null } } });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Aultrum ID"
        description="Chorals move with the carer: the same Aultrum ID links their Peak across organisations into one balance. Only trust a system that signs carers in with Aultrum ID, as any Aultrum ID it sends is believed."
      />
      <p className="text-sm text-slate-600">{linked.toLocaleString("en-GB")} Peak member{linked === 1 ? "" : "s"} linked by Aultrum ID.</p>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead className="bg-slate-50"><tr><Th>System</Th><Th>Organisation</Th><Th>Sends Aultrum IDs</Th><Th /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {platforms.map((p) => (
              <tr key={p.id}>
                <Td><span className="font-medium text-slate-900">{p.name}</span>{p.builtIn ? <p className="text-xs text-slate-500">Elements app</p> : null}</Td>
                <Td>{p.organization.name}</Td>
                <Td><Badge tone={p.sharesAultrumId ? "green" : "slate"}>{p.sharesAultrumId ? "Trusted" : "Not trusted"}</Badge></Td>
                <Td className="text-right">
                  <form action={toggleSharesAultrumIdAction}>
                    <input type="hidden" name="id" value={p.id} />
                    <button type="submit" className="text-sm font-medium text-brand-700 hover:text-brand-800">{p.sharesAultrumId ? "Stop trusting" : "Trust"}</button>
                  </form>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
