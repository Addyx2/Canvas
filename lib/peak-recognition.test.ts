import assert from "node:assert/strict";
import { test } from "node:test";

import { RECOGNITION_BADGES, recognitionSchema } from "./peak/recognition";
import { readPeakSettings } from "./peak/settings";

test("co-worker recognition earns 10 Chorals by default, adjustable", () => {
  assert.equal(readPeakSettings({}).recognition, 10);
  assert.equal(readPeakSettings({ peak: { recognition: 25 } }).recognition, 25);
});

test("co-workers can't give the family-praise badge", () => {
  assert.ok(!RECOGNITION_BADGES.some((b) => b.key === "family_praise"));
  assert.ok(RECOGNITION_BADGES.some((b) => b.key === "team_player"));
});

test("a recognition needs a note and defaults to Team player", () => {
  assert.equal(recognitionSchema.safeParse({ memberId: "m1", note: " " }).success, false);
  const ok = recognitionSchema.parse({ memberId: "m1", note: "Covered my Saturday" });
  assert.equal(ok.badge, "team_player");
});
