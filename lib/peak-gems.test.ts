import assert from "node:assert/strict";
import { test } from "node:test";

import { GEM_CATEGORIES, gemCategoryLabel, tradeable } from "./peak/gem-categories";

test("Gems cover holidays, car insurance and gas and energy bills", () => {
  assert.equal(GEM_CATEGORIES.holiday, "Sponsored holiday");
  assert.equal(GEM_CATEGORIES.car_insurance, "Car insurance paid off");
  assert.equal(GEM_CATEGORIES.energy, "Gas and energy bills");
  assert.equal(gemCategoryLabel("nonsense"), "Another treat");
});

test("a Gem with no Choral cost is issued only, never traded", () => {
  assert.equal(tradeable({ cost: 0 }), false);
  assert.equal(tradeable({ cost: 5000 }), true);
});
