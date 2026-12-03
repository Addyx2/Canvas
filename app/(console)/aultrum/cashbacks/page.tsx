import { redirect } from "next/navigation";

import { Badge, Card, EmptyState, PageHeader, Td, Th } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CASHBACK_STATUS, ratePercent } from "@/lib/peak/cashback-rules";
import { isAultrumStaff } from "@/lib/staff";

import { setStatusAction, togglePartnerAction, toggleProviderAction } from "./actions";
import { PartnerForm, ProviderForm, PurchaseForm } from "./Forms";

export const metadata = { title: "Cashbacks" };
export const dynamic = "force-dynamic";

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const TONE = { PENDING: "amber", CONFIRMED: "blue", PAID: "green", REVERSED: "slate" } as const;
const NEXT = { PENDING: ["CONFIRMED", "REVERSED"], CONFIRMED: ["PAID", "REVERSED"], PAID: [], REVERSED: [] } as const;
const ACTION = { CONFIRMED: "Confirm", PAID: "Mark paid", REVERSED: "Returned" } as const;

export default async function CashbacksPage() {
  const user = await requireUser();
  if (!(await isAultrumStaff(user))) redirect("/dashboard");
  const [partners, earnings, members, providers] = await Promise.all([
    prisma.cashbackPartner.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], include: { _count: { select: { earnings: true } } } }),
    prisma.cashbackEarning.findMany({ orderBy: { createdAt: "desc" }, take: 50, include: { partner: { select: { name: true } }, member: { select: { name: true } } } }),
    prisma.peakMember.findMany({ orderBy: { name: "asc" }, take: 500, select: { personId: true, name: true, installationId: true, installation: { select: { tenantName: true } } } }),
    prisma.cashbackProvider.findMany({ orderBy: { createdAt: "desc" }, include: { _count: { select: { links: { where: { linkedAt: { not: null }, removedAt: null } } } } } }),
  ]);
  const connected = providers.some((p) => p.active);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cashbacks"
        description="Partner stores give every carer on Peak a flat rate back on what they spend, with nothing to claim. The money comes from the store, not the employer, so managers never see it."
      />
      <Card className="space-y-3 p-5">
        <h2 className="font-display text-lg font-semibold">Cashback provider</h2>
        <p className="text-sm text-slate-600">
          Carers link a card on the provider&apos;s own page, so card numbers never reach Peak or the employer. The provider reports purchases at partner stores to a signed address (see docs/CASHBACK_PROVIDER.md). Carers link with the newest active provider.
        </p>
        <ProviderForm />
        {providers.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {providers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className={p.active ? "" : "opacity-50"}>
                  <p className="text-sm font-medium text-slate-900">{p.name} {p.active ? null : <span className="text-xs text-slate-500">(paused)</span>}</p>
                  <p className="text-xs text-slate-500">{p._count.links} linked card{p._count.links === 1 ? "" : "s"} · <span className="font-mono">/api/cashback/providers/{p.id}/events</span></p>
                </div>
                <form action={toggleProviderAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <button type="submit" className="text-sm font-medium text-brand-700 hover:text-brand-800">{p.active ? "Pause" : "Resume"}</button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-display text-lg font-semibold">Partner stores</h2>
        <PartnerForm />
        {partners.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {partners.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className={p.active ? "" : "opacity-50"}>
                  <p className="text-sm font-medium text-slate-900">{p.name} · {ratePercent(p.rateBps)} back {p.active ? null : <span className="text-xs text-slate-500">(paused)</span>}</p>
                  <p className="text-xs text-slate-500">{[p.description || null, p.merchantRef ? `provider ref ${p.merchantRef}` : connected ? "no provider ref yet" : null, `${p._count.earnings} purchase${p._count.earnings === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                </div>
                <form action={togglePartnerAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <button type="submit" className="text-sm font-medium text-brand-700 hover:text-brand-800">{p.active ? "Pause" : "Resume"}</button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-display text-lg font-semibold">Record a purchase</h2>
        <p className="text-sm text-slate-600">
          {connected ? "The provider reports card purchases itself. Record here only purchases a store reports directly." : "Prototype: a cashback provider isn't connected yet. Until it is, record purchases a store reports here."} Each store reference counts once. Cashback starts as on its way, becomes due once the return window has passed, then paid.
        </p>
        {partners.some((p) => p.active) && members.length ? (
          <PurchaseForm
            partners={partners.filter((p) => p.active).map((p) => ({ id: p.id, label: `${p.name} (${ratePercent(p.rateBps)})` }))}
            members={members.map((m) => ({ value: `${m.installationId}:${m.personId}`, label: `${m.name} · ${m.installation.tenantName}` }))}
          />
        ) : (
          <p className="text-sm text-slate-500">Add a partner store first. Carers appear once they&apos;re on Peak.</p>
        )}
      </Card>

      {earnings.length === 0 ? (
        <EmptyState title="No purchases yet" description="Recorded purchases and their cashback appear here." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead className="bg-slate-50"><tr><Th>Carer</Th><Th>Store</Th><Th>Spent</Th><Th>Cashback</Th><Th>Status</Th><Th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {earnings.map((e) => (
                <tr key={e.id}>
                  <Td><span className="font-medium text-slate-900">{e.member.name}</span><p className="font-mono text-xs text-slate-500">{e.reference}</p></Td>
                  <Td>{e.partner.name}<p className="text-xs text-slate-500">{e.purchasedAt.toLocaleDateString("en-GB")}</p></Td>
                  <Td className="tabular-nums">{pounds(e.spendPence)}</Td>
                  <Td className="tabular-nums font-medium">{pounds(e.cashbackPence)}</Td>
                  <Td><Badge tone={TONE[e.status]}>{CASHBACK_STATUS[e.status]}</Badge></Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-3">
                      {NEXT[e.status].map((to) => (
                        <form key={to} action={setStatusAction}>
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="to" value={to} />
                          <button type="submit" className="text-sm font-medium text-brand-700 hover:text-brand-800">{ACTION[to]}</button>
                        </form>
                      ))}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
