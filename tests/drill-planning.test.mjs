import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { loadLib } from "./helpers/load-ts.mjs";

const lib = await loadLib(["drill-planning.ts"]);
const { nextAllowedTime, pickMember, pickScenario, isValidTimeZone, recentlyDrilled, describeLocal } = await lib.import("drill-planning");
test.after(lib.cleanup);
const scenarios = JSON.parse(await readFile(new URL("../lib/scenarios.json", import.meta.url), "utf8"));
const now = new Date("2026-10-22T15:00:00Z");
const at = (iso, timeZone) => nextAllowedTime(iso, timeZone, now).at?.toISOString();

test("quiet hours follow the household's own time zone", () => {
  assert.equal(at("2026-10-22T18:00:00Z", "America/New_York"), "2026-10-22T18:00:00.000Z", "2 p.m. in New York sends as asked");
  assert.equal(at("2026-10-23T03:00:00Z", "America/New_York"), "2026-10-23T12:00:00.000Z", "11 p.m. moves to 8 a.m. next morning");
  assert.equal(at("2026-10-23T07:30:00Z", "America/Los_Angeles"), "2026-10-23T15:00:00.000Z", "12:30 a.m. moves to 8 a.m. Pacific");
  assert.equal(at("2026-10-22T22:00:00Z", "Europe/London"), "2026-10-23T07:00:00.000Z", "11 p.m. BST moves to 8 a.m. BST");
  assert.equal(at("2026-10-22T22:00:00Z", undefined), "2026-10-22T22:00:00.000Z", "with no saved time zone the drill goes out when asked, never at a guessed 3 a.m.");
});

test("quiet-hour shifts land on 8:00 local in half-hour zones and across a DST change", () => {
  const before = new Date("2027-03-13T12:00:00Z");
  const shift = (iso, zone) => nextAllowedTime(iso, zone, before).at.toISOString();
  assert.equal(shift("2027-03-13T17:30:00Z", "Asia/Kolkata"), "2027-03-14T02:30:00.000Z", "11 p.m. IST to 8:00 IST");
  assert.equal(shift("2027-03-13T17:15:00Z", "Asia/Kathmandu"), "2027-03-14T02:15:00.000Z", "11 p.m. NPT to 8:00 NPT");
  assert.equal(shift("2027-03-14T02:30:00Z", "America/St_Johns"), "2027-03-14T10:30:00.000Z", "11 p.m. NST to 8:00 NDT, after the clocks change");
  assert.equal(shift("2027-03-14T04:30:00Z", "America/New_York"), "2027-03-14T12:00:00.000Z", "11:30 p.m. EST to 8:00 EDT");
});

test("impossible calendar dates are refused instead of rolled over", () => {
  assert.deepEqual(nextAllowedTime("2026-10-31T25:00:00Z", "UTC", now), { error: "invalid_send_at" });
  assert.deepEqual(nextAllowedTime("2026-02-30T10:00:00Z", "UTC", new Date("2026-02-28T00:00:00Z")), { error: "invalid_send_at" }, "February 30 is not March 2");
  assert.match(describeLocal(new Date("2026-12-11T04:14:00Z"), "America/Chicago"), /Thursday, December 10, 2026.*10:14/);
});

test("spacing counts when a drill lands, not when it was queued", () => {
  const history = [{ memberId: "ruth", scenarioId: "toll-unpaid", createdAt: new Date("2026-10-20T00:00:00Z"), deliverAt: new Date("2026-10-23T16:00:00Z") }];
  assert.equal(recentlyDrilled("ruth", history, new Date("2026-10-23T09:00:00Z")), true, "7 hours before a queued drill lands");
  assert.equal(recentlyDrilled("ruth", history, new Date("2026-10-22T15:00:00Z")), false);
  assert.equal(recentlyDrilled("leo", history, new Date("2026-10-23T16:00:00Z")), false);
});

test("send times in the past send now, and far-future or invalid times are refused", () => {
  assert.equal(at("2026-10-01T12:00:00Z", "UTC"), now.toISOString());
  assert.deepEqual(nextAllowedTime("2026-10-30T12:00:00Z", "UTC", now), { error: "send_at_too_far" });
  assert.deepEqual(nextAllowedTime("next tuesday", "UTC", now), { error: "invalid_send_at" });
  assert.deepEqual(nextAllowedTime("2026-10-22T18:00:00", "UTC", now), { error: "invalid_send_at" }, "a time without a zone is refused, not guessed");
  assert.equal(nextAllowedTime("2026-10-22T13:00:00-05:00", "America/Chicago", now).at.toISOString(), "2026-10-22T18:00:00.000Z");
  assert.equal(isValidTimeZone("America/Chicago"), true);
  assert.equal(isValidTimeZone("Mars/Base"), false);
});

test("surprise drills go to whoever has had the fewest, then waited longest", () => {
  const members = ["ruth", "leo", "maya"].map((id) => ({ id, name: id, email: `${id}@example.test`, householdId: "h" }));
  const past = (memberId, date) => ({ memberId, scenarioId: "toll-unpaid", createdAt: new Date(date), deliverAt: new Date(date) });
  const history = [past("ruth", "2026-10-01"), past("leo", "2026-10-05")];
  assert.equal(pickMember(members, history).id, "maya");
  assert.equal(pickMember(members.slice(0, 2), history).id, "ruth");
});

test("surprise lures avoid repeats and the member's last category", () => {
  const history = [{ memberId: "ruth", scenarioId: "parcel-redelivery", createdAt: new Date("2026-10-01"), deliverAt: new Date("2026-10-01") }];
  for (let i = 0; i < 50; i++) {
    const pick = pickScenario(scenarios, history, "ruth");
    assert.notEqual(pick.id, "parcel-redelivery");
    assert.notEqual(pick.category, "delivery");
  }
  const seenAll = scenarios.map((scenario, index) => ({ memberId: "ruth", scenarioId: scenario.id, createdAt: new Date(Date.UTC(2026, 0, index + 1)), deliverAt: new Date(Date.UTC(2026, 0, index + 1)) }));
  assert.equal(pickScenario(scenarios, seenAll, "ruth", () => 0).id, scenarios[0].id, "oldest-seen lure comes back first");
});
