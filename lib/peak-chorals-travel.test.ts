import assert from "node:assert/strict";
import { test } from "node:test";

import { cashOutLimit } from "./peak/ledger";

test("cash-outs use only Chorals earned with this employer", () => {
  assert.equal(cashOutLimit(1500, 400), 400); // 1,100 came from elsewhere
  assert.equal(cashOutLimit(300, 900), 300); // spent elsewhere: never more than they have
  assert.equal(cashOutLimit(800, -200), 0); // spent more here than earned here
});
