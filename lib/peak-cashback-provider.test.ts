import assert from "node:assert/strict";
import { test } from "node:test";

import { signWebhook, verifyWebhook } from "./webhook-signature";
import { providerEvent } from "./peak/cashback-events";

test("a provider's purchase report is read in full", () => {
  const e = providerEvent.parse({ type: "purchase.made", data: { ref: "cbl_1", transactionId: "t1", merchantRef: "store-9", amountPence: 2500, at: "2026-12-03T10:00:00Z" } });
  assert.equal(e.type, "purchase.made");
  if (e.type === "purchase.made") assert.equal(e.data.currency, "GBP");
});

test("reports Peak can't use are turned away", () => {
  const bad = [
    { type: "purchase.made", data: { ref: "cbl_1", transactionId: "t1", merchantRef: "s", amountPence: 2500, currency: "EUR", at: "2026-12-03T10:00:00Z" } },
    { type: "purchase.made", data: { ref: "cbl_1", transactionId: "t1", merchantRef: "s", amountPence: -5, at: "2026-12-03T10:00:00Z" } },
    { type: "card.linked", data: { ref: "cbl_1", last4: "4111111111111111" } }, // never a full card number
    { type: "cashback.paid", data: { transactionIds: [] } },
    { type: "card.charged", data: {} },
  ];
  for (const b of bad) assert.equal(providerEvent.safeParse(b).success, false, JSON.stringify(b));
});

test("only a correctly signed, recent body is trusted", () => {
  const body = JSON.stringify({ type: "card.removed", data: { ref: "cbl_1" } });
  const now = Date.now();
  const header = signWebhook(body, "cbs_secret", now);
  assert.equal(verifyWebhook(body, header, "cbs_secret", now), true);
  assert.equal(verifyWebhook(body, header, "cbs_other", now), false);
  assert.equal(verifyWebhook(`${body} `, header, "cbs_secret", now), false);
  assert.equal(verifyWebhook(body, header, "cbs_secret", now + 10 * 60_000), false);
  assert.equal(verifyWebhook(body, null, "cbs_secret", now), false);
});
