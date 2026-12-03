import assert from "node:assert/strict";
import { test } from "node:test";

import { countLabel, goalWindow, ordinal, rank } from "./peak/passionboard-rules";

test("ranks by the goal's count; ties share a place; nobody at zero is listed", () => {
  const r = rank([
    { memberId: "a", name: "Ann", count: 4 },
    { memberId: "b", name: "Ben", count: 7 },
    { memberId: "c", name: "Cat", count: 4 },
    { memberId: "d", name: "Dev", count: 0 },
    { memberId: "e", name: "Eve", count: 1 },
  ]);
  assert.deepEqual(r.map((s) => [s.name, s.place]), [["Ben", 1], ["Ann", 2], ["Cat", 2], ["Eve", 4]]);
});

test("goals run all time or between dates", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  assert.equal(goalWindow({ startsAt: null, endsAt: null }, now), "All time");
  assert.equal(goalWindow({ startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T23:59:59Z" }, now), "1 Dec – 31 Dec");
  assert.equal(goalWindow({ startsAt: "2026-11-01T00:00:00Z", endsAt: "2026-11-30T23:59:59Z" }, now), "Ended 30 Nov");
});

test("plain wording", () => {
  assert.equal(countLabel("pickups", 1), "1 shift picked up");
  assert.equal(countLabel("shifts", 12), "12 visits");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 21, 22, 113].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "21st", "22nd", "113th"]);
});
