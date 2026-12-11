import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, getTableColumns, gt, inArray, like, sql } from "drizzle-orm";
import scenariosData from "./scenarios.json";
import { brands } from "./brands";
import { db, ensureSchema } from "./db";
import { getMailAdapter } from "./mail";
import { attempts, botInstalls, drillEvents, householdAgreements, householdLog, members, organizers } from "./schema";
import { stopUrlFor } from "./stop-link";
import { MAX_MEMBERS, drillStatus, nextAllowedTime, pickMember, pickScenario, recentlyDrilled, type DrillStatus, type PastDrill } from "./drill-planning";
import type { Attempt, BotInstall, DrillEvent, HouseholdAgreement, Member, Scenario, ScenarioCategory, StoppedBy } from "./types";

export const scenarios = scenariosData as Scenario[];
type Db = typeof db;
const caps = ["members:read", "members:write", "drills:send", "events:read", "household:pause"];

// Household-wide limits. A real family needs a few drills a month; these keep an abused install code
// from turning Family Drill into a bulk mailer. They count from HouseholdLog, which removing a member
// does not erase.
export const LIMITS = { drillsPerHour: 5, newMembersPerDay: 12, headsUpPerDay: 12, headsUpRepeatDays: 30 } as const;
const HOUR = 3_600_000, DAY = 24 * HOUR;

// Timestamps are written by the app, never by the database's now(), so stored times are UTC no matter
// what time zone the database session uses.
const now = () => new Date();
export const recipientHash = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

const agreement = (row: typeof householdAgreements.$inferSelect & { organizerName: string | null }): HouseholdAgreement => ({ id: row.id, organizerName: row.organizerName ?? "Organizer", termsVersion: row.termsVersion, status: row.status, activatedAt: row.activatedAt?.toISOString(), timeZone: row.timeZone ?? undefined });
const attempt = (row: typeof attempts.$inferSelect): Attempt => ({ id: row.id, memberId: row.memberId, scenarioId: row.scenarioId, drillToken: row.drillToken, createdAt: row.createdAt.toISOString(), scheduledFor: row.scheduledFor?.toISOString(), providerMessageId: row.providerMessageId });
const publicInstall = (row: typeof botInstalls.$inferSelect & { organizerEmail?: string | null }): Omit<BotInstall, "token"> => ({ active: Boolean(row.active), organizerEmail: row.organizerEmail ?? null, caps, householdPaused: Boolean(row.householdPaused) });
const stoppedBy = (row: { optedOutAt: Date | null; optedOutBy: string | null }): StoppedBy | null => row.optedOutAt ? (row.optedOutBy === "member" ? "member" : "organizer") : null;
const toMember = (row: typeof members.$inferSelect): Member => ({ id: row.id, name: row.name, email: row.email, householdId: row.householdId, receivingDrills: !row.optedOutAt, stoppedBy: stoppedBy(row), relationship: row.relationship, agreedAt: row.agreedAt?.toISOString() ?? null, agreedVia: row.agreedVia });

type LogKind = "drill" | "heads-up" | "member.added" | "member.stopped" | "member.restarted";
async function householdIdFor(organizerId: string, q: Db = db) { const [row] = await q.select({ id: householdAgreements.id }).from(householdAgreements).where(eq(householdAgreements.organizerId, organizerId)); return row?.id; }
async function writeLog(householdId: string, kind: LogKind, values: { memberId?: string; email?: string }, q: Db = db) {
  const [row] = await q.insert(householdLog).values({ householdId, kind, memberId: values.memberId ?? null, recipientHash: values.email ? recipientHash(values.email) : null, createdAt: now() }).returning({ id: householdLog.id });
  return row.id;
}
async function countLog(householdId: string, kind: LogKind, since: Date, email?: string, q: Db = db) {
  const [row] = await q.select({ total: count() }).from(householdLog).where(and(eq(householdLog.householdId, householdId), eq(householdLog.kind, kind), gt(householdLog.createdAt, since), email ? eq(householdLog.recipientHash, recipientHash(email)) : undefined));
  return row?.total ?? 0;
}
// A relative who pressed "Stop" themselves stays stopped, even if they are removed and added again.
async function stoppedThemselves(householdId: string, email: string, q: Db = db) {
  const [latest] = await q.select({ kind: householdLog.kind }).from(householdLog).where(and(eq(householdLog.householdId, householdId), eq(householdLog.recipientHash, recipientHash(email)), inArray(householdLog.kind, ["member.stopped", "member.restarted"]))).orderBy(desc(householdLog.createdAt)).limit(1);
  return latest?.kind === "member.stopped";
}

// Holds a per-household Postgres lock while fn runs and runs fn's queries on that locked connection,
// so parallel calls (an MCP batch, an agent's parallel tool calls) see each other's writes.
export async function withHouseholdLock<T>(organizerId: string, fn: (q: Db) => Promise<T>): Promise<T> {
  await ensureSchema();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`household:${organizerId}`}))`);
    return fn(tx as unknown as Db);
  });
}

export async function getHousehold(organizerId: string) { await ensureSchema(); const [row] = await db.select({ ...getTableColumns(householdAgreements), organizerName: organizers.name }).from(householdAgreements).innerJoin(organizers, eq(householdAgreements.organizerId, organizers.id)).where(eq(householdAgreements.organizerId, organizerId)); return row ? agreement(row) : undefined; }
export async function activateHousehold(organizerId: string, q: Db = db) { await ensureSchema(); await q.update(householdAgreements).set({ status: "active", activatedAt: sql`coalesce(${householdAgreements.activatedAt}, ${now().toISOString()}::timestamp)` }).where(eq(householdAgreements.organizerId, organizerId)); }
export const allCategories: ScenarioCategory[] = ["delivery", "bank-payment", "subscriptions", "tech-support", "school-kids", "account-lockout"];
export type DrillPreferences = { enabledCategories: ScenarioCategory[]; smsPreview: boolean; timeZone: string | null; organizerName: string | null };
export async function getDrillPreferences(organizerId: string, q: Db = db): Promise<DrillPreferences> { await ensureSchema(); const [row] = await q.select({ enabledCategories: householdAgreements.enabledCategories, smsPreview: householdAgreements.smsPreview, timeZone: householdAgreements.timeZone, organizerName: organizers.name }).from(householdAgreements).innerJoin(organizers, eq(householdAgreements.organizerId, organizers.id)).where(eq(householdAgreements.organizerId, organizerId)); return { enabledCategories: (row?.enabledCategories?.split(",").filter(Boolean) ?? allCategories) as ScenarioCategory[], smsPreview: Boolean(row?.smsPreview), timeZone: row?.timeZone ?? null, organizerName: row?.organizerName ?? null }; }
export async function setDrillPreferences(organizerId: string, changes: Partial<Omit<DrillPreferences, "organizerName">> & { organizerName?: string }) { await ensureSchema(); const enabledCategories = changes.enabledCategories && allCategories.filter((category) => changes.enabledCategories!.includes(category)); const values = { ...(enabledCategories && { enabledCategories: enabledCategories.join(",") }), ...(changes.smsPreview !== undefined && { smsPreview: changes.smsPreview ? 1 : 0 }), ...(changes.timeZone !== undefined && { timeZone: changes.timeZone }) }; if (Object.keys(values).length) await db.update(householdAgreements).set(values).where(eq(householdAgreements.organizerId, organizerId)); if (changes.organizerName?.trim()) await db.update(organizers).set({ name: changes.organizerName.trim() }).where(eq(organizers.id, organizerId)); return getDrillPreferences(organizerId); }
// The setup page saves the organizer's browser time zone if none is set, so quiet hours work from the start.
export async function setDetectedTimeZone(organizerId: string, timeZone: string) { await ensureSchema(); await db.update(householdAgreements).set({ timeZone }).where(and(eq(householdAgreements.organizerId, organizerId), sql`${householdAgreements.timeZone} is null`)); }
export async function getMembers(organizerId: string, q: Db = db): Promise<Member[]> { await ensureSchema(); return (await q.select(getTableColumns(members)).from(members).innerJoin(householdAgreements, and(eq(members.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId))).orderBy(members.name)).map(toMember); }

export type AddMemberError = "household_not_found" | "member_exists" | "household_full" | "stopped_themselves" | "add_limit";
// Callers validate name and email first (lib/validation.ts).
// agreedVia records where the organizer confirmed the person agreed ("assistant" or "web"), with the time.
export async function addMember(organizerId: string, name: string, email: string, relationship: string | null = null, agreedVia = "assistant"): Promise<{ member: Member } | { error: AddMemberError }> {
  return withHouseholdLock(organizerId, async (q) => {
    const householdId = await householdIdFor(organizerId, q);
    if (!householdId) return { error: "household_not_found" };
    const address = email.trim().toLowerCase(), existing = await getMembers(organizerId, q);
    if (existing.some((member) => member.email === address)) return { error: "member_exists" };
    if (existing.length >= MAX_MEMBERS) return { error: "household_full" };
    if (await stoppedThemselves(householdId, address, q)) return { error: "stopped_themselves" };
    if (await countLog(householdId, "member.added", new Date(Date.now() - DAY), undefined, q) >= LIMITS.newMembersPerDay) return { error: "add_limit" };
    const [created] = await q.insert(members).values({ name: name.trim(), email: address, householdId, relationship, agreedAt: now(), agreedVia }).returning();
    await writeLog(householdId, "member.added", { memberId: created.id, email: address }, q);
    return { member: toMember(created) };
  });
}

export type HeadsUpResult = { sent: true } | { sent: false; reason: "member_not_found" | "already_sent" | "daily_limit" | "delivery_failed" };
// One heads-up per address per month and a daily cap per household, so the heads-up can't be used to
// mail strangers. The log row is claimed under the household lock before sending.
export async function sendHeadsUp(organizerId: string, memberId: string): Promise<HeadsUpResult> {
  const claim = await withHouseholdLock(organizerId, async (q): Promise<{ reason: "member_not_found" | "already_sent" | "daily_limit" } | { member: Member; logId: string }> => {
    const householdId = await householdIdFor(organizerId, q), member = (await getMembers(organizerId, q)).find((item) => item.id === memberId);
    if (!householdId || !member) return { reason: "member_not_found" };
    if (await countLog(householdId, "heads-up", new Date(Date.now() - LIMITS.headsUpRepeatDays * DAY), member.email, q)) return { reason: "already_sent" };
    if (await countLog(householdId, "heads-up", new Date(Date.now() - DAY), undefined, q) >= LIMITS.headsUpPerDay) return { reason: "daily_limit" };
    return { member, logId: await writeLog(householdId, "heads-up", { memberId, email: member.email }, q) };
  });
  if ("reason" in claim) return { sent: false, reason: claim.reason };
  const [organizer] = await db.select({ name: organizers.name, email: organizers.email }).from(organizers).where(eq(organizers.id, organizerId));
  try {
    await getMailAdapter().sendHeadsUp({ member: claim.member, organizer: organizer?.name?.trim() || organizer?.email || "Your family organizer", stopUrl: stopUrlFor(claim.member.id) });
    return { sent: true };
  } catch (error) {
    console.error(`[family-drill] heads-up email to member ${memberId} failed`, error);
    await db.delete(householdLog).where(eq(householdLog.id, claim.logId));
    return { sent: false, reason: "delivery_failed" };
  }
}

export type UpdateMemberError = "member_not_found" | "member_exists" | "stopped_themselves" | "add_limit" | "nothing_to_update";
// Callers validate name and email first. Stopping by the organizer keeps history; a stop the relative
// made themselves can only be undone by that relative (from their own lesson page). A new email address
// is a new recipient, so it passes the same stop and daily-add checks as addMember, under the same lock.
export async function updateMember(organizerId: string, id: string, changes: { name?: string; email?: string; relationship?: string | null; receivingDrills?: boolean }): Promise<{ member: Member } | { error: UpdateMemberError }> {
  return withHouseholdLock(organizerId, async (q) => {
    const householdId = await householdIdFor(organizerId, q);
    const all = householdId ? await getMembers(organizerId, q) : [], member = all.find((item) => item.id === id);
    if (!householdId || !member) return { error: "member_not_found" };
    if (changes.receivingDrills === true && member.stoppedBy === "member") return { error: "stopped_themselves" };
    const values: Partial<typeof members.$inferInsert> = {};
    if (changes.name !== undefined) values.name = changes.name.trim();
    const address = changes.email?.trim().toLowerCase();
    if (address !== undefined && address !== member.email) {
      if (all.some((item) => item.id !== id && item.email === address)) return { error: "member_exists" };
      if (await stoppedThemselves(householdId, address, q)) return { error: "stopped_themselves" };
      if (await countLog(householdId, "member.added", new Date(Date.now() - DAY), undefined, q) >= LIMITS.newMembersPerDay) return { error: "add_limit" };
      Object.assign(values, { email: address, agreedAt: now() });
    }
    if (changes.relationship !== undefined) values.relationship = changes.relationship;
    if (changes.receivingDrills !== undefined && changes.receivingDrills !== member.receivingDrills) Object.assign(values, changes.receivingDrills ? { optedOutAt: null, optedOutBy: null } : { optedOutAt: now(), optedOutBy: "organizer" });
    if (!Object.keys(values).length) return changes.receivingDrills === undefined && changes.email === undefined ? { error: "nothing_to_update" } : { member };
    const [row] = await q.update(members).set(values).where(eq(members.id, id)).returning();
    if (values.email) await writeLog(householdId, "member.added", { memberId: id, email: address }, q);
    return { member: toMember(row) };
  });
}

export type CancelOutcome = { cancelled: string[]; notCancelled: { drillId: string; scheduledFor?: string; reason: string }[] };
// Removing someone first pulls their queued emails out of the provider's schedule, so nobody who was
// removed still gets one (and lands on a dead link).
export async function deleteMember(organizerId: string, id: string): Promise<({ removed: true } & CancelOutcome) | undefined> {
  await ensureSchema();
  if (!(await getMembers(organizerId)).some((member) => member.id === id)) return;
  const outcome = await cancelScheduledDrills(organizerId, { memberId: id });
  await db.delete(members).where(eq(members.id, id));
  return { removed: true, ...outcome };
}

async function installForToken(token: string) { const [row] = await db.select({ install: botInstalls, organizerId: householdAgreements.organizerId, organizerEmail: organizers.email }).from(botInstalls).innerJoin(householdAgreements, eq(botInstalls.householdId, householdAgreements.id)).innerJoin(organizers, eq(householdAgreements.organizerId, organizers.id)).where(eq(botInstalls.token, token)); return row; }
export async function authenticateBot(token: string | null) { await ensureSchema(); if (!token) return; const row = await installForToken(token); return row?.install.active ? { organizerId: row.organizerId, token } : undefined; }
export async function getInstall(token: string) { await ensureSchema(); const row = await installForToken(token); return row ? publicInstall({ ...row.install, organizerEmail: row.organizerEmail }) : undefined; }
// Replacing the code retires the old one but never changes whether the household is paused: a pause
// someone asked for stays in place until the organizer resumes on purpose.
export async function verifyInstall(organizerId: string, rotate = false) {
  await ensureSchema();
  const household = await getHousehold(organizerId); if (!household) return;
  await activateHousehold(organizerId);
  const [existing] = await db.select().from(botInstalls).where(eq(botInstalls.householdId, household.id));
  const [organizer] = await db.select({ email: organizers.email }).from(organizers).where(eq(organizers.id, organizerId));
  if (existing?.active && !rotate) return { ...publicInstall({ ...existing, organizerEmail: organizer?.email }), installId: existing.id, botToken: existing.token };
  const token = crypto.randomUUID();
  const [row] = await db.insert(botInstalls).values({ householdId: household.id, token, active: 1, householdPaused: 0 }).onConflictDoUpdate({ target: botInstalls.householdId, set: { token, active: 1 } }).returning();
  return { ...publicInstall({ ...row, organizerEmail: organizer?.email }), installId: row.id, botToken: token };
}
export async function setPaused(organizerId: string, paused: boolean) { await ensureSchema(); const [row] = await db.update(botInstalls).set({ householdPaused: paused ? 1 : 0 }).from(householdAgreements).where(and(eq(botInstalls.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId))).returning(); if (!row) return undefined; const [organizer] = await db.select({ email: organizers.email }).from(organizers).where(eq(organizers.id, organizerId)); return publicInstall({ ...row, organizerEmail: organizer?.email }); }
// Pausing also pulls every queued email out of the provider's schedule; resume never brings them back.
export async function pauseHousehold(organizerId: string) { const install = await setPaused(organizerId, true); return { install, ...await cancelScheduledDrills(organizerId, {}) }; }
async function getOperationState(organizerId: string, q: Db = db) { const [row] = await q.select({ active: botInstalls.active, paused: botInstalls.householdPaused, status: householdAgreements.status }).from(botInstalls).innerJoin(householdAgreements, eq(botInstalls.householdId, householdAgreements.id)).where(eq(householdAgreements.organizerId, organizerId)); return row; }
export async function isPaused(organizerId: string) { await ensureSchema(); return Boolean((await getOperationState(organizerId))?.paused); }
export async function canOperate(organizerId: string, q: Db = db) {
  await ensureSchema();
  let state = await getOperationState(organizerId, q);
  if (state?.active && !state.paused && state.status === "draft") {
    await activateHousehold(organizerId, q);
    state = await getOperationState(organizerId, q);
  }
  return Boolean(state?.active && !state.paused && state.status === "active");
}

export async function findAttempt(token: string) { await ensureSchema(); const [row] = await db.select().from(attempts).where(eq(attempts.drillToken, token)); return row ? attempt(row) : undefined; }
export async function getRevealContext(token: string) { await ensureSchema(); const [row] = await db.select({ attempt: attempts, memberName: members.name, organizerName: organizers.name }).from(attempts).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, eq(members.householdId, householdAgreements.id)).innerJoin(organizers, eq(householdAgreements.organizerId, organizers.id)).where(eq(attempts.drillToken, token)); const scenario = row && scenarios.find((item) => item.id === row.attempt.scenarioId); return row && scenario ? { attempt: attempt(row.attempt), scenario, memberName: row.memberName, organizerName: row.organizerName?.trim() || null } : undefined; }
export async function findAttemptById(organizerId: string, id: string) { await ensureSchema(); const [row] = await db.select({ attempt: attempts }).from(attempts).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, and(eq(members.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId))).where(eq(attempts.id, id)); return row ? attempt(row.attempt) : undefined; }
async function addEvent(found: Pick<Attempt, "id">, type: DrillEvent["type"], summary: string) { await db.insert(drillEvents).values({ attemptId: found.id, type, summary, occurredAt: now() }).onConflictDoNothing(); }
export async function hasLureEngagement(attemptId: string) { await ensureSchema(); const [row] = await db.select({ total: count() }).from(drillEvents).where(and(eq(drillEvents.attemptId, attemptId), eq(drillEvents.type, "lure.engaged"))); return Boolean(row?.total); }

// Drills that reached (or will reach) someone; failed and cancelled ones don't count toward spacing or fairness.
async function drillHistory(organizerId: string, q: Db = db): Promise<PastDrill[]> {
  const rows = await q.select({ id: attempts.id, memberId: attempts.memberId, scenarioId: attempts.scenarioId, createdAt: attempts.createdAt, scheduledFor: attempts.scheduledFor }).from(attempts).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, and(eq(members.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId)));
  const settled = rows.length ? await q.select({ attemptId: drillEvents.attemptId }).from(drillEvents).where(and(inArray(drillEvents.attemptId, rows.map((row) => row.id)), inArray(drillEvents.type, ["drill.failed", "drill.cancelled"]))) : [];
  const skip = new Set(settled.map((row) => row.attemptId));
  return rows.filter((row) => !skip.has(row.id)).map((row) => ({ memberId: row.memberId, scenarioId: row.scenarioId, createdAt: row.createdAt, deliverAt: row.scheduledFor ?? row.createdAt }));
}

export type DrillRequestError = "install_inactive_or_paused" | "rate_limited" | "member_not_found" | "member_opted_out" | "everyone_recently_drilled" | "no_members" | "no_enabled_categories" | "scenario_not_found" | "scenario_disabled" | "invalid_send_at" | "send_at_too_far" | "delivery_failed";
type PlannedDrill = { attempt: Attempt; member: Member; scenario: Scenario };
// The checks and the insert run under the household lock, so parallel calls can't slip past the hourly
// limit or all land on the same person. The email is sent after the lock is released. With an
// idempotencyKey, a retry returns the first drill instead of sending another.
// createdVia says who asked for the drill ("assistant" or "web"), so an assistant can tell its own drills from the dashboard's.
export async function createBotDrill(organizerId: string, memberId?: string, scenarioId = "surprise", sendAt?: string, options: { idempotencyKey?: string; createdVia?: string } = {}): Promise<{ error: DrillRequestError } | (PlannedDrill & { replayed?: boolean })> {
  const plan = await withHouseholdLock(organizerId, async (q): Promise<{ error: DrillRequestError } | { replay: PlannedDrill } | { planned: PlannedDrill }> => {
    if (!await canOperate(organizerId, q)) return { error: "install_inactive_or_paused" };
    const householdId = (await householdIdFor(organizerId, q))!;
    // Without a key, the same explicit request (same person, email and time) within two minutes is
    // treated as a retry: nobody should get the same practice email twice in a row.
    const implicitPrefix = !options.idempotencyKey && memberId ? `${householdId}:auto:${createHash("sha256").update(`${memberId}|${scenarioId}|${sendAt ?? ""}`).digest("hex").slice(0, 24)}:` : null;
    const key = options.idempotencyKey ? `${householdId}:${options.idempotencyKey}` : implicitPrefix ? `${implicitPrefix}${Date.now()}` : null;
    const householdMembers = await getMembers(organizerId, q);
    if (key) {
      const match = implicitPrefix ? and(like(attempts.idempotencyKey, `${implicitPrefix}%`), gt(attempts.createdAt, new Date(Date.now() - 2 * 60_000))) : eq(attempts.idempotencyKey, key);
      const [existing] = await q.select().from(attempts).where(match).orderBy(desc(attempts.createdAt)).limit(1);
      if (existing) {
        const [failed] = await q.select({ id: drillEvents.id }).from(drillEvents).where(and(eq(drillEvents.attemptId, existing.id), eq(drillEvents.type, "drill.failed")));
        const member = householdMembers.find((item) => item.id === existing.memberId), scenario = scenarios.find((item) => item.id === existing.scenarioId);
        // An explicit key always gets its first outcome back; an implicit retry of a failed send tries again.
        if (!implicitPrefix && (failed || !member || !scenario)) return { error: "delivery_failed" };
        if (!failed && member && scenario) return { replay: { attempt: attempt(existing), member, scenario } };
      }
    }
    if (await countLog(householdId, "drill", new Date(Date.now() - HOUR), undefined, q) >= LIMITS.drillsPerHour) return { error: "rate_limited" };
    if (!householdMembers.length) return { error: "no_members" };
    const { enabledCategories, timeZone } = await getDrillPreferences(organizerId, q);
    const sendTime = nextAllowedTime(sendAt, timeZone);
    if ("error" in sendTime) return sendTime;
    // Anything due within a minute is handed off at once, so it is recorded as sent now, not "scheduled".
    const deliverAt = sendTime.at.valueOf() <= Date.now() + 60_000 ? now() : sendTime.at;
    const history = await drillHistory(organizerId, q);
    let member: Member | undefined;
    if (memberId) {
      member = householdMembers.find((item) => item.id === memberId);
      if (!member) return { error: "member_not_found" };
      if (!member.receivingDrills) return { error: "member_opted_out" };
    } else {
      const receiving = householdMembers.filter((item) => item.receivingDrills);
      if (!receiving.length) return { error: "no_members" };
      const due = receiving.filter((item) => !recentlyDrilled(item.id, history, deliverAt));
      if (!due.length) return { error: "everyone_recently_drilled" };
      member = pickMember(due, history);
    }
    const eligible = scenarios.filter((item) => enabledCategories.includes(item.category));
    if (!eligible.length) return { error: "no_enabled_categories" };
    const requested = scenarios.find((item) => item.id === scenarioId);
    if (scenarioId !== "surprise" && !requested) return { error: "scenario_not_found" };
    if (requested && !eligible.includes(requested)) return { error: "scenario_disabled" };
    const scenario = requested ?? pickScenario(eligible, history, member.id);
    const [created] = await q.insert(attempts).values({ memberId: member.id, scenarioId: scenario.id, scheduledFor: deliverAt, createdAt: now(), idempotencyKey: key, createdVia: options.createdVia ?? "assistant" }).returning();
    await writeLog(householdId, "drill", { memberId: member.id, email: member.email }, q);
    return { planned: { attempt: attempt(created), member, scenario } };
  });
  if ("error" in plan) return plan;
  if ("replay" in plan) return { ...plan.replay, replayed: true };
  const { attempt: result, member, scenario } = plan.planned;
  let providerMessageId: string | undefined;
  try {
    providerMessageId = await getMailAdapter().sendDrill({ attempt: result, member, scenario });
  } catch (error) {
    console.error(`[family-drill] delivery failed for drill ${result.id}`, error);
    await addEvent(result, "drill.failed", `The ${scenario.fromName} drill to ${member.name} could not be delivered.`);
    return { error: "delivery_failed" };
  }
  // The email is with the provider now. A bookkeeping failure below must not turn into "delivery failed",
  // or a retry would send a second email.
  const scheduled = Date.parse(result.scheduledFor ?? result.createdAt) > Date.now() + 60_000;
  try {
    if (providerMessageId) await db.update(attempts).set({ providerMessageId }).where(eq(attempts.id, result.id));
    // A stop, pause or cancel_drill that landed while the provider call was in flight recorded the
    // cancellation without a message id to cancel, so pull the email out of the provider's queue here.
    if (providerMessageId && scheduled) {
      const [cancelled] = await db.select({ id: drillEvents.id }).from(drillEvents).where(and(eq(drillEvents.attemptId, result.id), eq(drillEvents.type, "drill.cancelled")));
      if (cancelled) await cancelAtProvider(providerMessageId);
    }
    await addEvent(result, "drill.sent", `${scenario.fromName} drill "${scenario.subject}" ${scheduled ? `scheduled for ${result.scheduledFor}` : "sent"} to ${member.name}.`);
  } catch (error) {
    console.error(`[family-drill] drill ${result.id} was handed to the provider but its record could not be updated`, error);
  }
  console.info(`[family-drill] drill ${result.id} ${scheduled ? `scheduled for ${result.scheduledFor}` : "sent"} to member ${member.id}`);
  return { attempt: { ...result, providerMessageId }, member, scenario };
}
export async function recordReveal(token: string) { await ensureSchema(); const found = await findAttempt(token); if (found) await addEvent(found, "drill.revealed", "The member opened the drill link."); return found; }
export async function recordLureOpened(token: string) { await ensureSchema(); const found = await findAttempt(token); if (found) await addEvent(found, "lure.engaged", "The member confirmed they clicked the link in the email."); return found; }
// typed is a yes/no flag the page sets when either field had text; the values themselves never leave the browser.
export async function recordCredentialSubmit(token: string, typed: boolean) { await ensureSchema(); const found = await findAttempt(token); if (found) { await addEvent(found, "lure.engaged", "The member pressed Sign in on the practice page."); if (typed) await addEvent(found, "credentials.submitted", "The member typed into the practice sign-in page and pressed Sign in; nothing they typed was sent or stored."); } return found; }

export type BotEvent = { cursor: string; type: string; at: string; drillId: string | null; memberName: string; summary: string };
// Drill events plus a relative's own stop and restart, oldest first. since is a cursor or an ISO date.
export async function getBotEvents(organizerId: string, since?: string): Promise<BotEvent[]> {
  await ensureSchema();
  const rows = await db.select({ event: drillEvents, attempt: attempts, memberName: members.name }).from(drillEvents).innerJoin(attempts, eq(drillEvents.attemptId, attempts.id)).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, and(eq(members.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId))).orderBy(asc(drillEvents.occurredAt));
  const householdId = await householdIdFor(organizerId);
  const memberLog = householdId ? await db.select().from(householdLog).where(and(eq(householdLog.householdId, householdId), inArray(householdLog.kind, ["member.stopped", "member.restarted"]))) : [];
  const names = new Map((await getMembers(organizerId)).map((member) => [member.id, member.name]));
  const items = [
    ...rows.map(({ event, attempt: found, memberName }) => ({ cursor: event.id, type: event.type, time: event.occurredAt, drillId: found.id, memberName, summary: event.summary })),
    ...memberLog.map((row) => { const name = names.get(row.memberId ?? "") ?? "A former household member"; return { cursor: row.id, type: row.kind, time: row.createdAt, drillId: null, memberName: name, summary: row.kind === "member.stopped" ? `${name} stopped practice emails themselves.` : `${name} turned practice emails back on themselves.` }; }),
  ].sort((a, b) => a.time.valueOf() - b.time.valueOf() || a.cursor.localeCompare(b.cursor));
  const index = since ? items.findIndex((item) => item.cursor === since) : -1;
  const cutoff = since && index < 0 ? Date.parse(since) : NaN;
  return items.filter((item, itemIndex) => itemIndex > index && (Number.isNaN(cutoff) || item.time.valueOf() > cutoff)).map(({ time, ...item }) => ({ ...item, at: time.toISOString() }));
}
export type DrillSummary = DrillStatus & { drillId: string; memberId: string; memberName: string; scenarioId: string; scenarioLabel: string; fromName: string; brand: string; category: ScenarioCategory; createdAt: string; scheduledFor?: string; createdVia: string | null };
export async function listDrills(organizerId: string, memberId?: string): Promise<DrillSummary[]> {
  await ensureSchema();
  const rows = await db.select({ attempt: attempts, memberName: members.name }).from(attempts).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, and(eq(members.householdId, householdAgreements.id), eq(householdAgreements.organizerId, organizerId))).where(memberId ? eq(attempts.memberId, memberId) : undefined).orderBy(desc(attempts.createdAt));
  const events = rows.length ? await db.select({ attemptId: drillEvents.attemptId, type: drillEvents.type }).from(drillEvents).where(inArray(drillEvents.attemptId, rows.map(({ attempt: row }) => row.id))) : [];
  return rows.map(({ attempt: row, memberName }) => {
    const scenario = scenarios.find((item) => item.id === row.scenarioId);
    return { drillId: row.id, memberId: row.memberId, memberName, scenarioId: row.scenarioId, scenarioLabel: scenario?.subject ?? row.scenarioId, fromName: scenario?.fromName ?? "", brand: scenario ? brands[scenario.brandId].name : "", category: scenario?.category ?? "delivery", createdAt: row.createdAt.toISOString(), scheduledFor: row.scheduledFor?.toISOString(), createdVia: row.createdVia, ...drillStatus(events.filter((event) => event.attemptId === row.id).map((event) => event.type), row.scheduledFor ?? undefined) };
  });
}
export async function getFamilyReport(organizerId: string) {
  const [householdMembers, drills] = await Promise.all([getMembers(organizerId), listDrills(organizerId)]);
  return householdMembers.map((member) => {
    const mine = drills.filter((drill) => drill.memberId === member.id);
    const own = mine.filter((drill) => !["failed", "scheduled", "cancelled"].includes(drill.outcome));
    const total = (test: (drill: DrillSummary) => boolean) => own.filter(test).length;
    return { memberId: member.id, name: member.name, relationship: member.relationship ?? null, receivingDrills: member.receivingDrills, stoppedBy: member.stoppedBy ?? null, scheduled: mine.filter((drill) => drill.outcome === "scheduled").length, drillsSent: own.length, clicked: total((drill) => drill.clicked), enteredDetails: total((drill) => drill.enteredDetails), reported: total((drill) => drill.reported), lastDrill: own[0] ? { drillId: own[0].drillId, scenarioLabel: own[0].scenarioLabel, outcome: own[0].outcome, createdAt: own[0].createdAt } : null };
  });
}

async function cancelAtProvider(messageId: string) {
  const adapter = getMailAdapter();
  try {
    await adapter.cancelDrill(messageId);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await adapter.cancelDrill(messageId);
  }
}
// Scheduled drills sit in the email provider's queue until their send time, so every stop has to pull
// them out too. One failure never stops the rest, and whatever couldn't be cancelled is reported.
export async function cancelScheduledDrills(organizerId: string, scope: { memberId?: string; drillId?: string }): Promise<CancelOutcome> {
  const pending = (await listDrills(organizerId, scope.memberId)).filter((drill) => drill.outcome === "scheduled" && (!scope.drillId || drill.drillId === scope.drillId));
  const outcome: CancelOutcome = { cancelled: [], notCancelled: [] };
  for (const drill of pending) {
    try {
      const [row] = await db.select({ providerMessageId: attempts.providerMessageId }).from(attempts).where(eq(attempts.id, drill.drillId));
      if (row?.providerMessageId) await cancelAtProvider(row.providerMessageId);
      await addEvent({ id: drill.drillId }, "drill.cancelled", `The scheduled ${drill.fromName} drill to ${drill.memberName} was cancelled.`);
      outcome.cancelled.push(drill.drillId);
    } catch (error) {
      console.error(`[family-drill] could not cancel scheduled drill ${drill.drillId}`, error);
      outcome.notCancelled.push({ drillId: drill.drillId, scheduledFor: drill.scheduledFor, reason: "The email provider didn't confirm the cancellation, so this practice email may still arrive." });
    }
  }
  return outcome;
}

// The relative's own way out, from a lesson page or the heads-up email. It is recorded as their own
// decision, so the organizer's assistant can't switch it back on.
async function stopThemselves(row: { memberId: string; email: string; householdId: string; organizerId: string; optedOutAt: Date | null; optedOutBy: string | null }) {
  if (!row.optedOutAt || row.optedOutBy !== "member") {
    await db.update(members).set({ optedOutAt: now(), optedOutBy: "member" }).where(eq(members.id, row.memberId));
    await writeLog(row.householdId, "member.stopped", { memberId: row.memberId, email: row.email });
  }
  try { await cancelScheduledDrills(row.organizerId, { memberId: row.memberId }); } catch (error) { console.error(`[family-drill] stop for member ${row.memberId} saved, cancelling queued drills failed`, error); }
}
const memberByToken = (token: string) => db.select({ memberId: members.id, email: members.email, householdId: members.householdId, organizerId: householdAgreements.organizerId, optedOutAt: members.optedOutAt, optedOutBy: members.optedOutBy }).from(attempts).innerJoin(members, eq(attempts.memberId, members.id)).innerJoin(householdAgreements, eq(members.householdId, householdAgreements.id)).where(eq(attempts.drillToken, token));
const memberById = (memberId: string) => db.select({ memberId: members.id, name: members.name, email: members.email, householdId: members.householdId, organizerId: householdAgreements.organizerId, organizerName: organizers.name, optedOutAt: members.optedOutAt, optedOutBy: members.optedOutBy }).from(members).innerJoin(householdAgreements, eq(members.householdId, householdAgreements.id)).innerJoin(organizers, eq(householdAgreements.organizerId, organizers.id)).where(eq(members.id, memberId));
export async function optOutByDrillToken(token: string) { await ensureSchema(); const [row] = await memberByToken(token); if (!row) return false; await stopThemselves(row); return true; }
export async function stopStateByDrillToken(token: string): Promise<StoppedBy | null> { await ensureSchema(); const [row] = await memberByToken(token); return row ? stoppedBy(row) : null; }
// Only a stop the relative made themselves can be undone here, by the same relative.
export async function restartByDrillToken(token: string) {
  await ensureSchema();
  const [row] = await memberByToken(token);
  if (!row || row.optedOutBy !== "member") return false;
  await db.update(members).set({ optedOutAt: null, optedOutBy: null }).where(eq(members.id, row.memberId));
  await writeLog(row.householdId, "member.restarted", { memberId: row.memberId, email: row.email });
  return true;
}
// The heads-up link can also undo a stop, but only one the relative made themselves.
export async function restartByMemberId(memberId: string) {
  await ensureSchema();
  const [row] = await memberById(memberId);
  if (!row || row.optedOutBy !== "member") return false;
  await db.update(members).set({ optedOutAt: null, optedOutBy: null }).where(eq(members.id, row.memberId));
  await writeLog(row.householdId, "member.restarted", { memberId: row.memberId, email: row.email });
  return true;
}
export async function headsUpSentAt(organizerId: string, memberId: string) {
  const householdId = await householdIdFor(organizerId);
  if (!householdId) return undefined;
  const [row] = await db.select({ createdAt: householdLog.createdAt }).from(householdLog).where(and(eq(householdLog.householdId, householdId), eq(householdLog.kind, "heads-up"), eq(householdLog.memberId, memberId))).orderBy(desc(householdLog.createdAt)).limit(1);
  return row?.createdAt;
}
export async function getStopContext(memberId: string) { await ensureSchema(); const [row] = await memberById(memberId); return row ? { name: row.name, organizerName: row.organizerName?.trim() || null, stoppedBy: stoppedBy(row) } : undefined; }
export async function optOutByMemberId(memberId: string) { await ensureSchema(); const [row] = await memberById(memberId); if (!row) return false; await stopThemselves(row); return true; }
export async function recordReport(organizerId: string, drillId: string) { const found = await findAttemptById(organizerId, drillId); if (found) await addEvent(found, "drill.reported", "The member spotted the drill and reported it to the organizer."); return found; }
