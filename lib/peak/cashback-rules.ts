// Peak Cashbacks' plain rules, kept apart so screens can use them.

/** Flat: the same rate on every purchase, rounded down to the penny. */
export function cashbackFor(spendPence: number, rateBps: number): number {
  if (spendPence <= 0 || rateBps <= 0) return 0;
  return Math.floor((spendPence * rateBps) / 10_000);
}

/** "3%" or "2.5%". */
export const ratePercent = (rateBps: number) => `${(rateBps / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;

export const CASHBACK_STATUS = {
  PENDING: "On its way",
  CONFIRMED: "Due",
  PAID: "Paid",
  REVERSED: "Returned",
} as const;
export type CashbackState = keyof typeof CASHBACK_STATUS;

/** Totals for a carer: on its way (pending or due) and paid. Returns don't count. */
export function cashbackTotals(earnings: { cashbackPence: number; status: CashbackState }[]) {
  let coming = 0;
  let paid = 0;
  for (const e of earnings) {
    if (e.status === "PAID") paid += e.cashbackPence;
    else if (e.status !== "REVERSED") coming += e.cashbackPence;
  }
  return { coming, paid };
}
