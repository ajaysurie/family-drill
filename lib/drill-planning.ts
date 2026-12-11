import type { DrillEventType, Member, Scenario, ScenarioCategory } from "./types";

export const QUIET_HOURS = { start: 21, end: 8 } as const;
export const MAX_SCHEDULE_LEAD_MS = 72 * 3_600_000;
export const MAX_MEMBERS = 12;

export function isValidTimeZone(timeZone: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone }); return true; } catch { return false; }
}

type WallClock = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function wallClock(date: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day"), hour: part("hour"), minute: part("minute"), second: part("second") };
}

// Milliseconds the zone is ahead of UTC at that instant.
function zoneOffset(date: Date, timeZone: string) {
  const wall = wallClock(date, timeZone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(date.valueOf() / 1000) * 1000;
}

// The instant when the wall clock in timeZone reads year-month-day hour:00 (Date.UTC rolls the day over).
function zonedInstant(year: number, month: number, day: number, hour: number, timeZone: string) {
  const guess = Date.UTC(year, month - 1, day, hour);
  const first = guess - zoneOffset(new Date(guess), timeZone);
  return new Date(guess - zoneOffset(new Date(first), timeZone));
}

export type SendTime = { at: Date } | { error: "invalid_send_at" | "send_at_too_far" };

// A time without "Z" or an offset is ambiguous, so it is refused rather than guessed.
const ISO_WITH_ZONE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

export function parseSendAt(requested: string) {
  const text = requested.trim(), match = ISO_WITH_ZONE.exec(text);
  if (!match) return;
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number), second = match[6] === undefined ? 0 : Number(match[6]);
  // new Date() quietly turns February 30 into March 2, so the fields must survive the round trip.
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return;
  const at = new Date(text);
  return Number.isNaN(at.valueOf()) ? undefined : at;
}

// Quiet hours are evaluated in the household's own time zone so nobody gets a 3 a.m. drill. A household
// with no saved time zone keeps the requested time, because guessing a zone could land in the middle of the night.
export function nextAllowedTime(requested: string | undefined, timeZone?: string | null, now = new Date()): SendTime {
  const asked = requested === undefined ? new Date(now) : parseSendAt(requested);
  if (!asked) return { error: "invalid_send_at" };
  if (asked.valueOf() - now.valueOf() > MAX_SCHEDULE_LEAD_MS) return { error: "send_at_too_far" };
  const at = asked < now ? new Date(now) : asked;
  if (!timeZone) return { at };
  const wall = wallClock(at, timeZone);
  if (wall.hour >= QUIET_HOURS.end && wall.hour < QUIET_HOURS.start) return { at };
  const day = wall.hour >= QUIET_HOURS.start ? wall.day + 1 : wall.day;
  return { at: zonedInstant(wall.year, wall.month, day, QUIET_HOURS.end, timeZone) };
}

// "Thursday, December 10, 2026, 10:14 PM CST" so an assistant resolves "tomorrow" in the family's zone, not its own.
export function describeLocal(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(date);
}

// deliverAt is when the email reaches the person: the scheduled time, or creation for immediate sends.
// Failed and cancelled drills never reached anyone, so callers leave them out of history.
export type PastDrill = { memberId: string; scenarioId: string; createdAt: Date; deliverAt: Date };
export const SPACING_MS = 12 * 3_600_000;

// True when the person already has a drill landing within 12 hours of the planned delivery time.
export const recentlyDrilled = (memberId: string, history: PastDrill[], deliverAt: Date) => history.some((drill) => drill.memberId === memberId && Math.abs(drill.deliverAt.valueOf() - deliverAt.valueOf()) < SPACING_MS);

// Spread drills across the family: fewest drills first, then whoever waited longest.
export function pickMember(members: Member[], history: PastDrill[]) {
  const stats = (id: string) => {
    const own = history.filter((drill) => drill.memberId === id);
    return { count: own.length, last: Math.max(0, ...own.map((drill) => drill.deliverAt.valueOf())) };
  };
  return [...members].sort((a, b) => { const x = stats(a.id), y = stats(b.id); return x.count - y.count || x.last - y.last || a.name.localeCompare(b.name); })[0];
}

// Prefer lures this person has never seen, from a different category than their last one.
export function pickScenario(eligible: Scenario[], history: PastDrill[], memberId: string, random = Math.random) {
  const own = history.filter((drill) => drill.memberId === memberId).sort((a, b) => b.deliverAt.valueOf() - a.deliverAt.valueOf());
  const lastSeen = (id: string) => own.findIndex((drill) => drill.scenarioId === id);
  const unseen = eligible.filter((scenario) => lastSeen(scenario.id) < 0);
  const pool = unseen.length ? unseen : [...eligible].sort((a, b) => lastSeen(b.id) - lastSeen(a.id)).slice(0, Math.max(1, Math.ceil(eligible.length / 2)));
  const lastCategory = eligible.find((scenario) => scenario.id === own[0]?.scenarioId)?.category;
  const fresh = pool.filter((scenario) => scenario.category !== lastCategory);
  const choices = fresh.length ? fresh : pool;
  return choices[Math.floor(random() * choices.length)];
}

export type DrillOutcome = "scheduled" | "sent" | "clicked" | "entered-details" | "reported" | "cancelled" | "failed";
export type DrillStatus = { outcome: DrillOutcome; clicked: boolean; confirmedByMember: boolean; enteredDetails: boolean; reported: boolean };

export function drillStatus(events: DrillEventType[], scheduledFor: Date | undefined, now = new Date()): DrillStatus {
  const has = (type: DrillEventType) => events.includes(type);
  const confirmedByMember = has("lure.engaged"), enteredDetails = has("credentials.submitted"), reported = has("drill.reported");
  const clicked = confirmedByMember || enteredDetails || has("drill.revealed");
  const outcome: DrillOutcome = has("drill.failed") ? "failed" : has("drill.cancelled") ? "cancelled" : enteredDetails ? "entered-details" : clicked ? "clicked" : reported ? "reported" : scheduledFor && scheduledFor > now ? "scheduled" : "sent";
  return { outcome, clicked, confirmedByMember, enteredDetails, reported };
}

export const categoryLabels: Record<ScenarioCategory, string> = {
  delivery: "Package & delivery",
  "bank-payment": "Bank, payment & toll alerts",
  subscriptions: "Subscriptions & cloud storage",
  "tech-support": "Tech support & virus notices",
  "school-kids": "School & kids accounts",
  "account-lockout": "Account lockouts & shared files",
};
