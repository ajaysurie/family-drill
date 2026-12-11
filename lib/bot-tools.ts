import { brands } from "./brands";
import { categoryLabels, describeLocal, isValidTimeZone, MAX_MEMBERS, QUIET_HOURS } from "./drill-planning";
import { appBaseUrl } from "./email-assets";
import { LIMITS, addMember, allCategories, canOperate, cancelScheduledDrills, createBotDrill, deleteMember, getBotEvents, getDrillPreferences, getFamilyReport, getMembers, headsUpSentAt, isPaused, listDrills, pauseHousehold, recordReport, scenarios, sendHeadsUp, setDrillPreferences, setPaused, updateMember, type DrillRequestError } from "./store";
import type { ScenarioCategory } from "./types";
import { cleanEmail, cleanName, cleanRelationship, NAME_MAX } from "./validation";

// One registry backs both the MCP server and the REST routes, so every assistant
// (Claude, ChatGPT, Grok Bot, Meta Muse, or a hand-written script) gets the same rules and errors.
type Input = Record<string, unknown>;
export type ToolResult = { status: number; body: unknown };
type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
// destructive marks calls that send email or overwrite or cancel something; clients may ask before running them.
export type BotTool = { name: string; title: string; description: string; inputSchema: JsonSchema; readOnly: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean; run(organizerId: string, input: Input): Promise<ToolResult> };

const ok = (body: unknown, status = 200): ToolResult => ({ status, body });
const fail = (status: number, error: string, hint?: string): ToolResult => ({ status, body: { error, ...(hint && { hint }) } });
const schema = (properties: Record<string, unknown> = {}, required: string[] = []): JsonSchema => ({ type: "object", properties, ...(required.length && { required }), additionalProperties: false });
const text = (description: string) => ({ type: "string", description });
const optionalString = (input: Input, key: string) => input[key] === undefined || input[key] === null ? undefined : typeof input[key] === "string" ? input[key] as string : null;
const limitFrom = (value: unknown, fallback: number, max: number) => typeof value === "number" && Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
const paused = () => fail(403, "household_paused_or_inactive", "Drills are paused or the household agreement is inactive. Ask the organizer whether to resume with resume_drills.");
const previewUrl = (scenarioId: string) => `${appBaseUrl()}/examples/${scenarioId}`;
const local = (iso: string | undefined, timeZone: string | null) => iso && timeZone ? describeLocal(new Date(iso), timeZone) : undefined;
const NAME_RULE = `a first name of up to ${NAME_MAX} letters (spaces, hyphens, apostrophes and periods are fine; no digits, links or @)`;
const RESTART_HOW = "Only they can turn practice emails back on, from the link in any Family Drill email they got (the heads-up email or a practice email). The organizer and the assistant can't.";
const STOPPED_THEMSELVES = `This person stopped practice emails themselves. ${RESTART_HOW} Don't add them again under another address.`;

const drillErrors: Record<DrillRequestError, [number, string]> = {
  install_inactive_or_paused: [403, "Drills are paused or the agreement is inactive. Ask the organizer before calling resume_drills."],
  rate_limited: [429, `A household can send at most ${LIMITS.drillsPerHour} drills per hour. One drill per person every week or two works best.`],
  member_not_found: [404, "Call list_members to get a valid memberId."],
  member_opted_out: [403, "This person stopped practice emails. Don't send them any."],
  everyone_recently_drilled: [429, "Everyone already has a drill landing within 12 hours of that time. Try a later sendAt, such as tomorrow or in a few days."],
  no_members: [400, "No one is set to receive drills. Add a family member with add_member."],
  no_enabled_categories: [400, "Every topic is turned off. Turn some on with update_preferences."],
  scenario_not_found: [400, "Call list_scenarios for valid ids, or use \"surprise\"."],
  scenario_disabled: [400, "That topic is turned off for this household. Pick another scenario or ask the organizer to enable it."],
  invalid_send_at: [400, "sendAt must be an ISO 8601 date-time with Z or an offset, such as 2026-11-03T15:30:00Z or 2026-11-03T09:30:00-06:00. Work it out from householdNow in get_status."],
  send_at_too_far: [400, "sendAt must be within the next 72 hours. For later drills, use your own reminder or routine and call send_drill then."],
  delivery_failed: [502, "The email provider rejected the message. Check the address with the organizer, then try again later."],
};

const nextSteps = async (organizerId: string, householdPaused: boolean) => {
  if (householdPaused) return ["Drills are paused. Don't send or schedule any. Only call resume_drills if the organizer asks to resume."];
  const [members, preferences, drills] = await Promise.all([getMembers(organizerId), getDrillPreferences(organizerId), listDrills(organizerId)]);
  const receiving = members.filter((member) => member.receivingDrills);
  return [
    !preferences.organizerName && "Ask the organizer for their first name and save it as organizerName with update_preferences. It appears in the heads-up email.",
    !preferences.timeZone && "Ask which time zone the family lives in and save it as timeZone with update_preferences. Quiet hours use it; until it is set, drills go out exactly when you ask.",
    !receiving.length && "Ask who to add: only the organizer's own family or people who live with them. For each person, get a first name and email address and confirm they already agreed to occasional practice emails; if not, ask the organizer to check with them first. Then call add_member with agreed: true. Recommend sendHeadsUp.",
    receiving.length > 0 && !drills.length && preferences.enabledCategories.length === allCategories.length && "Offer the topics from list_scenarios and ask whether any should be turned off.",
    receiving.length > 0 && !drills.length && "Offer to schedule the first surprise drill with send_drill and a sendAt one or two days from now, so the heads-up email arrives well before it.",
    drills.length > 0 && "Drills are running. Suggest about one per person every week or two, at varied times.",
  ].filter(Boolean);
};

export const botTools: BotTool[] = [
  { name: "get_status", title: "Check setup", readOnly: true, description: "Start here. Returns whether drills can run, the household's settings, member count, the household's current local time (householdNow; resolve words like tomorrow and tonight against it, not your own clock), and suggested next steps.", inputSchema: schema(), async run(organizerId) {
    const operating = await canOperate(organizerId);
    const [members, preferences, householdPaused] = await Promise.all([getMembers(organizerId), getDrillPreferences(organizerId), isPaused(organizerId)]);
    const receiving = members.filter((member) => member.receivingDrills).length, current = new Date();
    return ok({ canSendDrills: operating && receiving > 0, householdPaused, organizerName: preferences.organizerName, timeZone: preferences.timeZone, now: current.toISOString(), householdNow: preferences.timeZone ? describeLocal(current, preferences.timeZone) : null, quietHours: preferences.timeZone ? `${QUIET_HOURS.start}:00-${QUIET_HOURS.end}:00 household time` : "not set until timeZone is saved", memberCount: members.length, receivingDrills: receiving, stoppedThemselves: members.filter((member) => member.stoppedBy === "member").map((member) => member.name), ...(members.some((member) => member.stoppedBy === "member") && { stoppedThemselvesNote: RESTART_HOW }), enabledCategories: preferences.enabledCategories, nextSteps: await nextSteps(organizerId, householdPaused) });
  } },
  { name: "list_members", title: "List family members", readOnly: true, description: `List household members. receivingDrills is false for anyone who stopped practice emails; stoppedBy says who stopped them: "member" (the person did it themselves; ${RESTART_HOW}) or "organizer". agreedAt is when the organizer confirmed the person agreed.`, inputSchema: schema(), async run(organizerId) {
    return ok({ members: (await getMembers(organizerId)).map(({ id, name, email, relationship, receivingDrills, stoppedBy, agreedAt }) => ({ id, name, email, relationship: relationship ?? null, receivingDrills, stoppedBy: stoppedBy ?? null, agreedAt: agreedAt ?? null })) });
  } },
  { name: "add_member", title: "Add a family member", readOnly: false, destructive: true, openWorld: true, description: "Add one of the organizer's own family, or someone who lives with them, who personally agreed to occasional practice emails. Never add neighbors, friends, coworkers, or anyone who hasn't agreed, even if the organizer says they won't mind. Set agreed to true only after the organizer confirms the person agreed. Ask the organizer before setting sendHeadsUp; we recommend it, because the heads-up email tells the person practice emails are coming and gives them a way to stop.", inputSchema: schema({ name: text(`First name the emails should use, such as "Ruth": ${NAME_RULE}.`), email: text("Their email address."), agreed: { type: "boolean", const: true, description: "true only when the organizer confirmed this person agreed to occasional practice emails." }, relationship: text("Optional: how they're related to the organizer, such as mom, grandpa, son or partner. Helps match \"my mom got a weird email\" to the right person."), sendHeadsUp: { type: "boolean", description: "Send a friendly email that explains Family Drill and the 4-question scam check, with a link to stop. We recommend it." } }, ["name", "email", "agreed"]), async run(organizerId, input) {
    if (input.agreed !== true) return fail(400, "consent_required", "Only add someone after the organizer confirms that person agreed to occasional practice emails. Then call add_member again with agreed: true.");
    const name = cleanName(input.name), email = cleanEmail(input.email), relationship = input.relationship === undefined || input.relationship === null ? null : cleanRelationship(input.relationship);
    if (!name || !email || relationship === null && input.relationship !== undefined && input.relationship !== null) return fail(400, "invalid_member", `Provide ${NAME_RULE}, a valid email address, and an optional short relationship such as "mom".`);
    if (!await canOperate(organizerId)) return paused();
    const result = await addMember(organizerId, name, email, relationship);
    if ("error" in result) {
      const errors: Record<typeof result.error, ToolResult> = {
        household_not_found: fail(404, "household_not_found"),
        member_exists: fail(409, "member_exists", "That email is already in the household. Use list_members."),
        household_full: fail(403, "household_full", `A household can have up to ${MAX_MEMBERS} members. Family Drill is for one family, not groups or workplaces.`),
        stopped_themselves: fail(403, "stopped_themselves", STOPPED_THEMSELVES),
        add_limit: fail(429, "add_limit", `A household can add up to ${LIMITS.newMembersPerDay} people a day. Try again tomorrow.`),
      };
      return errors[result.error];
    }
    const member = result.member;
    const headsUp = input.sendHeadsUp === true ? await sendHeadsUp(organizerId, member.id) : undefined;
    const headsUpNote = headsUp && !headsUp.sent ? { already_sent: "They got a heads-up email in the last 30 days, so another wasn't sent.", daily_limit: "The household reached today's heads-up limit. They were added; the heads-up wasn't sent.", delivery_failed: "They were added, but the heads-up email couldn't be delivered. Check the address with the organizer.", member_not_found: "The heads-up wasn't sent." }[headsUp.reason] : undefined;
    return ok({ member: { id: member.id, name: member.name, email: member.email, relationship: member.relationship ?? null }, headsUpSent: Boolean(headsUp?.sent), ...(headsUpNote && { headsUpNote }) }, 201);
  } },
  { name: "update_member", title: "Update a family member", readOnly: false, destructive: true, idempotent: true, description: "Change a member's name, email or relationship, or restart drills the organizer paused for them (receivingDrills true, only if the person asks). To stop someone's drills, use stop_member. If the person stopped practice emails themselves (stoppedBy \"member\"), only they can restart them, and this tool refuses. A new email address counts as adding a person: only change it when the owner of the new address has agreed, and an address that stopped practice emails itself is refused.", inputSchema: schema({ memberId: text("Member id from list_members."), name: text(`New first name: ${NAME_RULE}.`), email: text("New email address."), relationship: text("How they're related to the organizer, such as mom or son."), receivingDrills: { type: "boolean", description: "false stops drills for this person and keeps their history." } }, ["memberId"]), async run(organizerId, input) {
    const rawName = optionalString(input, "name"), rawEmail = optionalString(input, "email"), rawRelationship = optionalString(input, "relationship"), receivingDrills = input.receivingDrills;
    if (typeof input.memberId !== "string" || rawName === null || rawEmail === null || rawRelationship === null || (receivingDrills !== undefined && typeof receivingDrills !== "boolean")) return fail(400, "invalid_member", "memberId is required; name, email and relationship must be strings; receivingDrills must be true or false.");
    const name = rawName === undefined ? undefined : cleanName(rawName), email = rawEmail === undefined ? undefined : cleanEmail(rawEmail), relationship = rawRelationship === undefined ? undefined : cleanRelationship(rawRelationship);
    if (name === null || email === null || relationship === null) return fail(400, "invalid_member", `Provide ${NAME_RULE}, a valid email address, or a short relationship such as "mom".`);
    if (name === undefined && email === undefined && relationship === undefined && receivingDrills === undefined) return fail(400, "nothing_to_update", "Send at least one of name, email, relationship or receivingDrills.");
    // Stopping someone's drills must work even while the household is paused.
    if (receivingDrills !== false && !await canOperate(organizerId)) return paused();
    const result = await updateMember(organizerId, input.memberId, { name, email, relationship, receivingDrills: receivingDrills as boolean | undefined });
    if ("error" in result) {
      if (result.error === "member_not_found") return fail(404, "member_not_found", "Call list_members to get a valid memberId.");
      if (result.error === "member_exists") return fail(409, "member_exists", "Another member already uses that email address.");
      if (result.error === "stopped_themselves") return fail(403, "stopped_themselves", STOPPED_THEMSELVES);
      if (result.error === "add_limit") return fail(429, "add_limit", `A new email address counts as adding a person, and a household can add up to ${LIMITS.newMembersPerDay} a day. Try again tomorrow.`);
      return fail(400, "nothing_to_update");
    }
    const outcome = receivingDrills === false ? await cancelScheduledDrills(organizerId, { memberId: result.member.id }) : { cancelled: [], notCancelled: [] };
    return ok({ member: { id: result.member.id, name: result.member.name, email: result.member.email, relationship: result.member.relationship ?? null, receivingDrills: result.member.receivingDrills, stoppedBy: result.member.stoppedBy ?? null }, cancelledDrills: outcome.cancelled, ...(outcome.notCancelled.length && { notCancelled: outcome.notCancelled }) });
  } },
  { name: "stop_member", title: "Stop practice emails for someone", readOnly: false, idempotent: true, description: "Use right away when anyone asks to stop getting practice emails, or when the organizer says to stop them for someone. It stops their drills, cancels any drill already scheduled for them, keeps their history, and works even while drills are paused. Don't argue or ask why.", inputSchema: schema({ memberId: text("Member id from list_members.") }, ["memberId"]), async run(organizerId, input) {
    if (typeof input.memberId !== "string") return fail(400, "invalid_member", "memberId is required.");
    const result = await updateMember(organizerId, input.memberId, { receivingDrills: false });
    if ("error" in result) return fail(404, "member_not_found", "Call list_members to get a valid memberId.");
    const outcome = await cancelScheduledDrills(organizerId, { memberId: result.member.id });
    return ok({ member: { id: result.member.id, name: result.member.name, receivingDrills: false, stoppedBy: result.member.stoppedBy ?? "organizer" }, cancelledDrills: outcome.cancelled, ...(outcome.notCancelled.length && { notCancelled: outcome.notCancelled }) });
  } },
  { name: "remove_member", title: "Remove a family member", readOnly: false, destructive: true, idempotent: true, description: "Delete a member and all their drill history, after cancelling any drill scheduled for them. To stop someone's drills and keep their history, use update_member with receivingDrills false instead.", inputSchema: schema({ memberId: text("Member id from list_members.") }, ["memberId"]), async run(organizerId, input) {
    if (typeof input.memberId !== "string") return fail(400, "invalid_member", "memberId is required.");
    const removed = await deleteMember(organizerId, input.memberId);
    if (!removed) return fail(404, "member_not_found", "Call list_members to get a valid memberId.");
    return ok({ removed: true, cancelledDrills: removed.cancelled, ...(removed.notCancelled.length && { notCancelled: removed.notCancelled }) });
  } },
  { name: "get_preferences", title: "Read drill settings", readOnly: true, description: "Read enabled topics, time zone, organizer name, and the SMS preview setting.", inputSchema: schema(), async run(organizerId) {
    return ok(await getDrillPreferences(organizerId));
  } },
  { name: "update_preferences", title: "Change drill settings", readOnly: false, idempotent: true, description: `Change any of these settings. enabledCategories is the full list of topics to allow and replaces the current list. It takes any of ${allCategories.join(", ")}. timeZone takes an IANA name such as America/Chicago. organizerName is the organizer's first name (${NAME_RULE}). smsPreview turns on a text-message preview in the web dashboard. It never sends texts.`, inputSchema: schema({ enabledCategories: { type: "array", items: { type: "string", enum: allCategories }, description: "Topics drills may use." }, timeZone: text("IANA time zone such as America/New_York."), organizerName: text("Organizer's first name, used in heads-up emails."), smsPreview: { type: "boolean" } }), async run(organizerId, input) {
    const { enabledCategories, timeZone, organizerName, smsPreview } = input;
    if (enabledCategories !== undefined && (!Array.isArray(enabledCategories) || enabledCategories.some((value) => !allCategories.includes(value as ScenarioCategory)))) return fail(400, "invalid_preferences", `enabledCategories must only contain: ${allCategories.join(", ")}.`);
    if (timeZone !== undefined && (typeof timeZone !== "string" || !isValidTimeZone(timeZone))) return fail(400, "invalid_preferences", "timeZone must be an IANA name such as America/Los_Angeles.");
    const name = organizerName === undefined ? undefined : cleanName(organizerName);
    if (name === null) return fail(400, "invalid_preferences", `organizerName must be ${NAME_RULE}.`);
    if (smsPreview !== undefined && typeof smsPreview !== "boolean") return fail(400, "invalid_preferences", "smsPreview must be true or false.");
    const saved = await setDrillPreferences(organizerId, { enabledCategories: enabledCategories as ScenarioCategory[] | undefined, timeZone: timeZone as string | undefined, organizerName: name, smsPreview: smsPreview as boolean | undefined });
    return ok({ ...saved, ...(saved.timeZone && { householdNow: describeLocal(new Date(), saved.timeZone), quietHours: `${QUIET_HOURS.start}:00-${QUIET_HOURS.end}:00 household time` }) });
  } },
  { name: "list_scenarios", title: "List practice emails", readOnly: true, description: "List the fictional practice emails available. Each one copies a real scam tactic using an invented company (brand). practiceSignIn means the email's link opens a practice sign-in page first. previewUrl is a public page the organizer can open to see the email and its lesson; opening it records nothing.", inputSchema: schema(), async run(organizerId) {
    const { enabledCategories } = await getDrillPreferences(organizerId);
    return ok({ scenarios: scenarios.map((scenario) => ({ id: scenario.id, category: scenario.category, topic: categoryLabels[scenario.category], brand: brands[scenario.brandId].name, from: scenario.fromName, subject: scenario.subject, tactic: scenario.lesson[0], practiceSignIn: Boolean(scenario.portalStage), previewUrl: previewUrl(scenario.id), enabled: enabledCategories.includes(scenario.category) })) });
  } },
  { name: "send_drill", title: "Send a practice email", readOnly: false, destructive: true, openWorld: true, description: "Send one surprise practice email. Omit memberId to pick the person with the fewest drills, skipping anyone with a drill landing within 12 hours or who stopped, and omit scenarioId to pick a lure they haven't seen. \"surprise\" means the same as omitting it. Pass a fresh idempotencyKey (any unique string) for each drill you mean to send, and reuse it when retrying after a timeout or error, so a retry never sends a second email. Never tell the recipient in advance which email or when. Quiet hours move late-night sends to 8:00 household time. previewUrl lets the organizer see the email; never open or share the recipient's own link.", inputSchema: schema({ memberId: text("Optional member id from list_members."), scenarioId: text("Optional scenario id from list_scenarios, or \"surprise\"."), sendAt: text("Optional ISO 8601 time within 72 hours, with Z or an offset. Work out times like tomorrow 9 a.m. from householdNow in get_status."), idempotencyKey: text("Optional unique string for this drill, up to 100 characters. Reuse it when retrying the same request.") }), async run(organizerId, input) {
    const memberId = optionalString(input, "memberId"), scenarioId = optionalString(input, "scenarioId"), sendAt = optionalString(input, "sendAt"), idempotencyKey = optionalString(input, "idempotencyKey");
    if (memberId === null || scenarioId === null || sendAt === null || idempotencyKey === null) return fail(400, "invalid_request", "memberId, scenarioId, sendAt and idempotencyKey must be strings.");
    if (idempotencyKey !== undefined && (!idempotencyKey.trim() || idempotencyKey.length > 100)) return fail(400, "invalid_request", "idempotencyKey must be 1 to 100 characters.");
    const result = await createBotDrill(organizerId, memberId, scenarioId, sendAt, { idempotencyKey });
    // One condition, one code: a paused or inactive household reads the same from every tool.
    if ("error" in result) { const [status, hint] = drillErrors[result.error]; return fail(status, result.error === "install_inactive_or_paused" ? "household_paused_or_inactive" : result.error, hint); }
    const { timeZone } = await getDrillPreferences(organizerId);
    const scheduledFor = result.attempt.scheduledFor;
    const headsUpAt = await headsUpSentAt(organizerId, result.member.id), landsAt = Date.parse(scheduledFor ?? result.attempt.createdAt);
    const hoursAfterHeadsUp = headsUpAt ? (landsAt - headsUpAt.valueOf()) / 3_600_000 : undefined;
    const note = hoursAfterHeadsUp !== undefined && hoursAfterHeadsUp >= 0 && hoursAfterHeadsUp < 24 ? `${result.member.name}'s heads-up email went out ${Math.max(1, Math.round(hoursAfterHeadsUp))} hours before this drill lands. Suggest a later day so they have time to read it; cancel_drill can move it.` : undefined;
    return ok({ drillId: result.attempt.id, memberId: result.member.id, memberName: result.member.name, scenarioId: result.scenario.id, scenarioLabel: result.scenario.subject, from: result.scenario.fromName, brand: brands[result.scenario.brandId].name, previewUrl: previewUrl(result.scenario.id), scheduledFor, ...(local(scheduledFor, timeZone) && { scheduledForLocal: local(scheduledFor, timeZone) }), ...(result.replayed && { replayed: true }), ...(note && { note }) }, result.replayed ? 200 : 201);
  } },
  { name: "cancel_drill", title: "Cancel a scheduled drill", readOnly: false, idempotent: true, description: "Cancel a drill that hasn't been delivered yet. Drills already delivered can't be recalled.", inputSchema: schema({ drillId: text("Drill id from send_drill or list_drills.") }, ["drillId"]), async run(organizerId, input) {
    if (typeof input.drillId !== "string") return fail(400, "invalid_request", "drillId is required.");
    if (!(await listDrills(organizerId)).some((drill) => drill.drillId === input.drillId)) return fail(404, "drill_not_found", "Call list_drills to get a valid drillId.");
    const outcome = await cancelScheduledDrills(organizerId, { drillId: input.drillId });
    if (outcome.cancelled.length) return ok({ cancelled: true });
    if (outcome.notCancelled.length) return fail(502, "cancel_failed", outcome.notCancelled[0].reason);
    return fail(409, "not_cancellable", "Only drills whose outcome is scheduled can be cancelled. Check list_drills.");
  } },
  { name: "list_drills", title: "List drills and outcomes", readOnly: true, description: "List drills newest first with their outcome: scheduled, sent, clicked, entered-details, reported, cancelled, or failed. brand is the invented company, which helps match \"a weird Riverline Bank email\" to a drill. createdVia says who asked for it: \"assistant\" (an assistant, maybe in another chat) or \"web\" (the organizer's web dashboard). previewUrl shows the organizer the email; never open the recipient's own link. createdAt is when the drill was queued; scheduledFor is when it sends. Returns the newest 25 unless you pass limit (up to 100).", inputSchema: schema({ memberId: text("Optional member id to filter by."), limit: { type: "integer", minimum: 1, maximum: 100, description: "How many drills to return, newest first. Default 25." } }), async run(organizerId, input) {
    const [drills, { timeZone }] = await Promise.all([listDrills(organizerId, typeof input.memberId === "string" ? input.memberId : undefined), getDrillPreferences(organizerId)]);
    const limit = limitFrom(input.limit, 25, 100);
    return ok({ drills: drills.slice(0, limit).map((drill) => ({ ...drill, previewUrl: previewUrl(drill.scenarioId), ...(local(drill.scheduledFor, timeZone) && { scheduledForLocal: local(drill.scheduledFor, timeZone) }) })), total: drills.length });
  } },
  { name: "get_drill", title: "Get coaching for a drill", readOnly: true, description: "Get one drill's outcome, its clues, and a short, kind coaching script for the organizer. clicked means the lesson page opened in a browser. confirmedByMember means the person pressed the button saying they clicked. enteredDetails means they typed into a practice sign-in page and pressed Sign in (nothing they typed was sent). lureDeliberate and lureEngagementMethod repeat confirmedByMember for older bots.", inputSchema: schema({ drillId: text("Drill id from send_drill or list_drills.") }, ["drillId"]), async run(organizerId, input) {
    if (typeof input.drillId !== "string") return fail(400, "invalid_request", "drillId is required.");
    const drill = (await listDrills(organizerId)).find((item) => item.drillId === input.drillId);
    if (!drill) return fail(404, "drill_not_found", "Call list_drills to get a valid drillId.");
    const scenario = scenarios.find((item) => item.id === drill.scenarioId);
    if (!scenario) return ok({ ...drill, lessonBullets: [], clues: [], coachingScript: "This practice email is no longer in Family Drill's library.", lureDeliberate: drill.confirmedByMember, lureEngagementMethod: drill.confirmedByMember ? "explicit_button" : null });
    const script = drill.reported && !drill.clicked ? `Great catch, ${drill.memberName}! You spotted the ${scenario.fromName} email and told me. That's what to do with a real one.` : drill.clicked ? `Hey ${drill.memberName}, that ${scenario.fromName} email was one of our practice ones. No harm done. The giveaways were: ${scenario.clues.map((clue) => clue.label.toLowerCase()).join("; ")}. Next time, pause and check with me first.` : `No click yet on the ${scenario.fromName} email. Don't mention it until a few days have passed.`;
    return ok({ ...drill, previewUrl: previewUrl(scenario.id), lessonBullets: scenario.lesson, clues: scenario.clues, coachingScript: script, lureDeliberate: drill.confirmedByMember, lureEngagementMethod: drill.confirmedByMember ? "explicit_button" : null });
  } },
  { name: "record_report", title: "Record that someone reported a drill", readOnly: false, idempotent: true, description: "Call when the organizer says a relative spotted a practice email and told them or forwarded it instead of clicking. First check with list_drills that a delivered drill to that same person matches the brand, sender or subject they describe, and pass that person's memberId. If nothing matches, it may be a real scam: tell the organizer not to click, and don't record it.", inputSchema: schema({ drillId: text("Drill id from list_drills whose brand, sender or subject matches what the person described."), memberId: text("Optional id of the person who reported it; refused if the drill went to someone else.") }, ["drillId"]), async run(organizerId, input) {
    if (typeof input.drillId !== "string" || (input.memberId !== undefined && typeof input.memberId !== "string")) return fail(400, "invalid_request", "drillId is required; memberId must be a string.");
    const drill = (await listDrills(organizerId)).find((item) => item.drillId === input.drillId);
    if (!drill) return fail(404, "drill_not_found", "Call list_drills to get a valid drillId.");
    if (input.memberId && input.memberId !== drill.memberId) return fail(409, "member_mismatch", `That drill went to ${drill.memberName}, not the person who reported it. Treat their email as possibly real: they shouldn't click, reply or call any number in it.`);
    if (["scheduled", "cancelled", "failed"].includes(drill.outcome)) return fail(409, "drill_not_delivered", "That drill hasn't been delivered, so the email the person saw wasn't a practice one. Tell the organizer it may be a real scam and not to click.");
    await recordReport(organizerId, input.drillId);
    return ok({ recorded: true, from: drill.fromName, subject: drill.scenarioLabel });
  } },
  { name: "get_family_report", title: "Family recap", readOnly: true, description: "Returns per-member totals of drills sent, clicked, details entered, and reported, plus each person's latest drill and whether they stopped practice emails. Use it for a friendly recap. Never rank people or present it as a score.", inputSchema: schema(), async run(organizerId) {
    return ok({ members: await getFamilyReport(organizerId) });
  } },
  { name: "list_events", title: "Read recent activity", readOnly: true, description: "Returns the activity feed, oldest first, up to limit events (default 50, max 200). Pass nextCursor back as since to get only newer events. Types: drill.sent (sent or scheduled), drill.revealed (the person opened the lesson page from the link), lure.engaged (they confirmed the click, or pressed Sign in on a practice page), credentials.submitted (they typed into a practice sign-in page; nothing they typed was sent), drill.reported (they told the organizer), drill.cancelled (a scheduled drill was cancelled), drill.failed (delivery failed), member.stopped (the person stopped practice emails themselves), member.restarted (they turned them back on themselves). Heads-up emails don't appear here.", inputSchema: schema({ since: text("Cursor from a previous call, or an ISO date."), limit: { type: "integer", minimum: 1, maximum: 200, description: "Maximum events to return. Default 50." } }), async run(organizerId, input) {
    const since = typeof input.since === "string" ? input.since : undefined, events = await getBotEvents(organizerId, since), page = events.slice(0, limitFrom(input.limit, 50, 200));
    return ok({ events: page, nextCursor: page.at(-1)?.cursor ?? since ?? null, hasMore: events.length > page.length });
  } },
  { name: "pause_drills", title: "Pause all drills", readOnly: false, idempotent: true, description: "Stop all drills for the household and cancel any that are already scheduled. Cancelled drills don't come back on resume.", inputSchema: schema(), async run(organizerId) {
    const { install, cancelled, notCancelled } = await pauseHousehold(organizerId);
    return ok({ paused: Boolean(install?.householdPaused), cancelledDrills: cancelled, ...(notCancelled.length && { notCancelled }) });
  } },
  { name: "resume_drills", title: "Resume drills", readOnly: false, idempotent: true, description: "Resume drills after a pause. Only do this when the organizer asks. Drills cancelled by the pause stay cancelled; schedule new ones with send_drill.", inputSchema: schema(), async run(organizerId) {
    return ok({ paused: Boolean((await setPaused(organizerId, false))?.householdPaused) });
  } },
];

export async function callBotTool(name: string, organizerId: string, input: unknown): Promise<ToolResult> {
  const tool = botTools.find((item) => item.name === name);
  if (!tool) return fail(404, "unknown_tool", `Call GET /api/bot/tools or tools/list for the available tools.`);
  if (input !== undefined && input !== null && (typeof input !== "object" || Array.isArray(input))) return fail(400, "invalid_request", "Arguments must be a JSON object.");
  try {
    return await tool.run(organizerId, (input ?? {}) as Input);
  } catch (error) {
    console.error(`[family-drill] tool ${name} failed`, error);
    return fail(500, "internal_error", "Something went wrong on Family Drill's side. Wait a minute and try again; if it keeps happening, tell the organizer.");
  }
}

export async function runBotTool(name: string, organizerId: string, input: unknown) {
  const { status, body } = await callBotTool(name, organizerId, input);
  return Response.json(body, { status });
}
