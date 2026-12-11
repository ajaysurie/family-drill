import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { describeLocal } from "../../lib/drill-planning";
import { getDrillPreferences, getFamilyReport, getHousehold, isPaused, LIMITS, scenarios, type DrillRequestError } from "../../lib/store";
import { logOut } from "../login/actions";
import { SubmitButton } from "../submit-button";
import { resumeDrills, sendDrill } from "./actions";

export const metadata = { title: "Drill report | Family Drill", robots: { index: false } };

const sendErrors: Record<DrillRequestError, string> = {
  install_inactive_or_paused: "Practice emails are paused, or your household agreement isn't active yet.",
  rate_limited: `You've sent ${LIMITS.drillsPerHour} practice emails in the last hour. Try again later. One every week or two per person works best.`,
  member_not_found: "That person isn't in your household anymore.",
  member_opted_out: "That person stopped practice emails, so nothing was sent.",
  everyone_recently_drilled: "Everyone already has a practice email landing within 12 hours. Try again tomorrow.",
  no_members: "No one is set to receive practice emails yet.",
  no_enabled_categories: "Every topic is turned off. Turn some back on from the Household page.",
  scenario_not_found: "That practice email isn't available anymore. Pick another.",
  scenario_disabled: "That topic is turned off. Pick another email or turn the topic back on from the Household page.",
  invalid_send_at: "That send time wasn't valid.",
  send_at_too_far: "Practice emails can be scheduled up to 72 hours ahead.",
  delivery_failed: "The email couldn't be delivered. Check the address, then try again later.",
};
const outcomeLabels: Record<string, string> = { scheduled: "scheduled", sent: "sent, no click yet", clicked: "clicked", "entered-details": "typed on the practice page", reported: "reported it", cancelled: "cancelled", failed: "not delivered" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ sendError?: string; sent?: string; scheduled?: string }> }) {
  const session = await auth(); if (!session?.user?.id) redirect("/login");
  const household = await getHousehold(session.user.id); if (!household) redirect("/login");
  const [status, report, preferences, householdPaused] = await Promise.all([searchParams, getFamilyReport(session.user.id), getDrillPreferences(session.user.id), isPaused(session.user.id)]);
  const error = status.sendError && sendErrors[status.sendError as DrillRequestError];
  const scheduledAt = status.scheduled && !Number.isNaN(Date.parse(status.scheduled)) ? new Date(status.scheduled) : undefined;
  const choices = scenarios.filter((scenario) => preferences.enabledCategories.includes(scenario.category));
  const canSend = household.status === "active" && !householdPaused;
  return <section><span className="eyebrow">Organizer tool</span><h1>Drill report</h1>
    <div className="legacy-notice"><div><strong>Review and send drills here when you need to.</strong><p>Your assistant is the main way to add family members and send drills. This dashboard is an optional organizer tool.</p></div><Link className="button" href="/docs/bot">See assistant setup →</Link></div>
    {householdPaused ? <form action={resumeDrills} className="notice"><p>Practice emails are paused.</p><SubmitButton className="secondary" pendingLabel="Resuming...">Resume practice emails</SubmitButton></form> : household.status !== "active" ? <p className="notice">Your household agreement isn&apos;t active yet. <Link href="/household">Review and agree to the terms</Link>.</p> : <p>Practice emails are on. <Link href="/household">Household and settings</Link></p>}
    {!preferences.timeZone && <p className="help">Set your time zone on the <Link href="/household">Household page</Link> so practice emails never arrive at night.</p>}
    {error && <p className="notice" role="alert">{error}</p>}
    {status.sent === "1" && <p className="notice" role="status">Practice email sent.</p>}
    {scheduledAt && <p className="notice" role="status">Scheduled for {preferences.timeZone ? describeLocal(scheduledAt, preferences.timeZone) : scheduledAt.toUTCString()}, because practice emails skip nighttime hours.</p>}
    {report.length ? <div className="table">
      {report.map((member) => <article className="row" key={member.memberId}>
        <div><h2>{member.name}</h2><p>{member.lastDrill ? `Last: ${member.lastDrill.scenarioLabel} (${outcomeLabels[member.lastDrill.outcome] ?? member.lastDrill.outcome})` : "No practice emails yet"}</p></div>
        <div><b>{member.drillsSent}</b><small> sent</small>{member.scheduled > 0 && <><br /><b>{member.scheduled}</b><small> scheduled</small></>}</div><div><b>{member.clicked}</b><small> clicked</small> · <b>{member.reported}</b><small> reported</small></div>
        {member.stoppedBy === "member" ? <span className="tag">Stopped practice emails themselves</span> : member.stoppedBy === "organizer" ? <span className="tag">Paused for this person</span> : canSend ? <form action={sendDrill}><input type="hidden" name="memberId" value={member.memberId} /><select name="scenarioId" aria-label={`Practice email for ${member.name}`}><option value="surprise">Surprise me</option>{choices.map((scenario) => <option value={scenario.id} key={scenario.id}>{scenario.subject}</option>)}</select><SubmitButton className="secondary" pendingLabel="Sending...">Send drill</SubmitButton></form> : null}
      </article>)}
    </div> : <p className="help">No one in your household yet. <Link href="/household">Add family members</Link> or ask your assistant to.</p>}
    <form action={logOut}><SubmitButton className="secondary">Sign out</SubmitButton></form>
  </section>;
}
