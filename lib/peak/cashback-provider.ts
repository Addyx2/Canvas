// The cashback provider connection (provider-neutral; docs/CASHBACK_PROVIDER.md).
// A provider links carers' cards on its own page and reports purchases at
// partner stores to Canvas, signed with a shared secret. Canvas never sees a
// card number: it gives the provider an opaque reference for each carer and
// keeps only the last four digits to show which card is linked.
import { randomBytes } from "node:crypto";

import { prisma } from "@/lib/db";
import { seal, unseal } from "@/lib/seal";
import { verifyWebhook } from "@/lib/webhook-signature";

import { providerEvent, type ProviderEvent } from "./cashback-events";
import { CashbackError, recordForMember, setCashbackStatus } from "./cashbacks";

export const PROVIDER_SIGNATURE_HEADER = "Cashback-Signature";

export async function addProvider(name: string, linkUrl: string) {
  const secret = `cbs_${randomBytes(24).toString("hex")}`;
  const provider = await prisma.cashbackProvider.create({ data: { name, linkUrl, signingSecret: await seal(secret) } });
  return { provider, secret };
}

/** The provider carers link cards with: the newest active one. */
export const activeProvider = () => prisma.cashbackProvider.findFirst({ where: { active: true }, orderBy: { createdAt: "desc" } });

/** Where a carer goes to link a card: the provider's page, with their opaque reference. */
export async function linkAddress(memberId: string, returnUrl: string): Promise<string | null> {
  const provider = await activeProvider();
  if (!provider) return null;
  const existing = await prisma.cashbackLink.findFirst({ where: { providerId: provider.id, memberId, removedAt: null }, orderBy: { createdAt: "desc" } });
  const link = existing ?? (await prisma.cashbackLink.create({ data: { providerId: provider.id, memberId, ref: `cbl_${randomBytes(16).toString("hex")}` } }));
  const url = new URL(provider.linkUrl);
  url.searchParams.set("ref", link.ref);
  url.searchParams.set("return", returnUrl);
  return url.toString();
}

export { providerEvent, type ProviderEvent };

export type HandleResult = { status: number; body: Record<string, unknown> };

/** Checks the provider's signature over the raw body. */
export async function verifyProvider(providerId: string, body: string, header: string | null) {
  const provider = await prisma.cashbackProvider.findUnique({ where: { id: providerId } });
  if (!provider || !provider.active) return null;
  const secret = await unseal(provider.signingSecret);
  return secret && verifyWebhook(body, header, secret) ? provider : null;
}

/** Applies one report from a provider. Repeats are harmless: purchases count once by transaction. */
export async function handleProviderEvent(providerId: string, event: ProviderEvent): Promise<HandleResult> {
  const reference = (transactionId: string) => `${providerId}:${transactionId}`;
  const move = async (transactionId: string, to: "CONFIRMED" | "PAID" | "REVERSED") => {
    const earning = await prisma.cashbackEarning.findUnique({ where: { reference: reference(transactionId) } });
    if (!earning) return "unknown";
    if (earning.status === to) return "already";
    // Paying a purchase that was never confirmed confirms it on the way.
    if (to === "PAID" && earning.status === "PENDING") await setCashbackStatus(earning.id, "CONFIRMED");
    try {
      await setCashbackStatus(earning.id, to);
      return "done";
    } catch (error) {
      if (error instanceof CashbackError) return "refused";
      throw error;
    }
  };

  switch (event.type) {
    case "card.linked": {
      const done = await prisma.cashbackLink.updateMany({ where: { providerId, ref: event.data.ref }, data: { linkedAt: new Date(), removedAt: null, last4: event.data.last4 ?? null } });
      return done.count ? { status: 200, body: { ok: true } } : { status: 404, body: { error: "Unknown ref" } };
    }
    case "card.removed": {
      await prisma.cashbackLink.updateMany({ where: { providerId, ref: event.data.ref }, data: { removedAt: new Date() } });
      return { status: 200, body: { ok: true } };
    }
    case "purchase.made": {
      const d = event.data;
      const [link, partner] = await Promise.all([
        prisma.cashbackLink.findUnique({ where: { ref: d.ref } }),
        prisma.cashbackPartner.findUnique({ where: { merchantRef: d.merchantRef } }),
      ]);
      if (!link || link.providerId !== providerId) return { status: 404, body: { error: "Unknown ref" } };
      // Not one of Peak's partner stores (or paused): nothing to earn, and nothing kept.
      if (!partner || !partner.active) return { status: 200, body: { ok: true, ignored: "Not a partner store" } };
      const { earning, duplicate } = await recordForMember({ partnerId: partner.id, memberId: link.memberId, spendPence: d.amountPence, purchasedAt: new Date(d.at), reference: reference(d.transactionId) });
      return { status: 200, body: { ok: true, duplicate, cashbackPence: earning.cashbackPence } };
    }
    case "purchase.refunded":
      return { status: 200, body: { ok: true, result: await move(event.data.transactionId, "REVERSED") } };
    case "purchase.confirmed":
      return { status: 200, body: { ok: true, result: await move(event.data.transactionId, "CONFIRMED") } };
    case "cashback.paid": {
      const results = await Promise.all(event.data.transactionIds.map((t) => move(t, "PAID")));
      return { status: 200, body: { ok: true, results } };
    }
  }
}
