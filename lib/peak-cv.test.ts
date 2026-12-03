import assert from "node:assert/strict";
import { test } from "node:test";

import { buildCv, onTimePercent, timeBetween, type CvFacts } from "./peak/cv-rules";

const facts: CvFacts = {
  name: "Sam Carer",
  places: [
    { name: "First Agency", since: new Date("2023-03-10T00:00:00Z"), visits: 400 },
    { name: "Second Agency", since: new Date("2025-06-01T00:00:00Z"), visits: 120 },
  ],
  visits: 520,
  onTime: 494,
  praise: 12,
  recognition: { Kindness: 2, "Team player": 5 },
  milestones: [
    { key: "check:abc", title: "Completed Moving and handling training", achievedAt: new Date("2025-07-01T00:00:00Z") },
    { key: "shifts:500", title: "500th visit completed", achievedAt: new Date("2025-05-01T00:00:00Z") },
  ],
  now: new Date("2026-12-03T00:00:00Z"),
};

test("time in care reads like a person would say it", () => {
  assert.equal(timeBetween(new Date("2023-03-10Z"), new Date("2026-12-03Z")), "3 years 8 months");
  assert.equal(timeBetween(new Date("2026-01-03Z"), new Date("2027-01-03Z")), "1 year");
  assert.equal(timeBetween(new Date("2026-11-20Z"), new Date("2026-12-03Z")), "Less than a month");
});

test("on-time share waits for enough visits", () => {
  assert.equal(onTimePercent(4, 4), null);
  assert.equal(onTimePercent(520, 494), 95);
  assert.equal(onTimePercent(10, 12), 100);
});

test("the CV is built from the facts, newest employer first, training apart from milestones", () => {
  const v = buildCv(facts, { headline: "Calm and reliable", hidden: [] });
  assert.equal(v.timeInCare, "3 years 8 months");
  assert.deepEqual(v.places?.map((p) => p.name), ["Second Agency", "First Agency"]);
  assert.deepEqual(v.visits, { completed: 520, onTimePercent: 95 });
  assert.deepEqual(v.praise?.recognition.map((r) => r.name), ["Team player", "Kindness"]);
  assert.deepEqual(v.training?.map((t) => t.title), ["Completed Moving and handling training"]);
  assert.deepEqual(v.milestones?.map((m) => m.title), ["500th visit completed"]);
});

test("sections the carer hides are left out entirely", () => {
  const v = buildCv(facts, { headline: "", hidden: ["places", "praise"] });
  assert.equal(v.places, null);
  assert.equal(v.praise, null);
  assert.ok(v.visits);
  assert.ok(!JSON.stringify(v).includes("First Agency"));
});
