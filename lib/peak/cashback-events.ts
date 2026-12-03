// What a cashback provider may report to Canvas (docs/CASHBACK_PROVIDER.md).
// Kept free of the database so it can be tested on its own.
import { z } from "zod";

const ref = z.string().min(1).max(200);

export const providerEvent = z.discriminatedUnion("type", [
  /** The carer finished linking a card on the provider's page. Only the last four digits come to Canvas. */
  z.object({ type: z.literal("card.linked"), data: z.object({ ref, last4: z.string().regex(/^\d{4}$/).optional() }) }),
  z.object({ type: z.literal("card.removed"), data: z.object({ ref }) }),
  /** A purchase on a linked card. Counted once by transactionId; ignored if the store isn't a partner. */
  z.object({
    type: z.literal("purchase.made"),
    data: z.object({ ref, transactionId: ref, merchantRef: ref, amountPence: z.number().int().positive().max(10_000_000), currency: z.literal("GBP").default("GBP"), at: z.string().datetime({ offset: true }) }),
  }),
  z.object({ type: z.literal("purchase.refunded"), data: z.object({ transactionId: ref }) }),
  /** The store's return window has passed. */
  z.object({ type: z.literal("purchase.confirmed"), data: z.object({ transactionId: ref }) }),
  z.object({ type: z.literal("cashback.paid"), data: z.object({ transactionIds: z.array(ref).min(1).max(500) }) }),
]);
export type ProviderEvent = z.infer<typeof providerEvent>;
