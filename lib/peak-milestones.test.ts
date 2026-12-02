import assert from "node:assert/strict";
import { test } from "node:test";

import { checkTitle, nextShiftStep, reached, yearsSince } from "./peak/milestone-rules";

const base = { shifts: 0, streak: 0, praise: 0, recognitions: 0, startedAt: null, now: new Date("2026-12-03T12:00:00Z") };

test("visit milestones, worded as work done", () => {
  const keys = reached({ ...base, shifts: 101 }).map((m) => m.title);
  assert.deepEqual(keys, ["First visit completed", "10th visit completed", "50th visit completed", "100th visit completed"]);
  assert.equal(nextShiftStep(101), 250);
  assert.equal(nextShiftStep(5000), null);
});

test("work anniversaries count whole years by date", () => {
  assert.equal(yearsSince(new Date("2024-12-04"), base.now), 1);
  assert.equal(yearsSince(new Date("2024-12-03"), base.now), 2);
  const titles = reached({ ...base, startedAt: new Date("2023-06-01") }).map((m) => m.title);
  assert.deepEqual(titles, ["1 year with the team", "2 years with the team", "3 years with the team"]);
});

test("streaks, praise and recognition each have their own steps", () => {
  const keys = reached({ ...base, streak: 25, praise: 1, recognitions: 10 }).map((m) => m.key);
  assert.deepEqual(keys, ["streak:10", "streak:25", "praise:1", "recognition:1", "recognition:10"]);
});

test("training keeps its course name; other checks stay plain", () => {
  assert.equal(checkTitle("training", "Moving and handling"), "Completed Moving and handling training");
  assert.equal(checkTitle("check", "DBS check"), "DBS check done");
});
