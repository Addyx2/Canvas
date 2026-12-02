import assert from "node:assert/strict";
import { test } from "node:test";

import { cashbackFor, cashbackTotals, ratePercent } from "./peak/cashback-rules";

test("cashback is a flat rate, rounded down to the penny", () => {
  assert.equal(cashbackFor(10_000, 300), 300); // 3% of £100
  assert.equal(cashbackFor(1_999, 250), 49); // 2.5% of £19.99 = 49.975p
  assert.equal(cashbackFor(0, 300), 0);
  assert.equal(ratePercent(300), "3%");
  assert.equal(ratePercent(250), "2.5%");
});

test("returned purchases don't count; paid is kept apart", () => {
  const t = cashbackTotals([
    { cashbackPence: 300, status: "PENDING" },
    { cashbackPence: 200, status: "CONFIRMED" },
    { cashbackPence: 150, status: "PAID" },
    { cashbackPence: 999, status: "REVERSED" },
  ]);
  assert.deepEqual(t, { coming: 500, paid: 150 });
});
