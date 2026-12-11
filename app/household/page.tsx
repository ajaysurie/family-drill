import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { categoryLabels } from "../../lib/drill-planning";
import { allCategories, getDrillPreferences, getHousehold, getMembers, scenarios } from "../../lib/store";
import { SubmitButton } from "../submit-button";
import { activateAgreement, savePreferences } from "./actions";
import { AddMemberForm } from "./add-member-form";

export const metadata = { title: "Household | Family Drill", robots: { index: false } };

const terms = [
  "The organizer may send surprise practice emails to people in the household who agreed.",
  "Every company and situation in a practice email is made up.",
  "A drill never asks for real passwords or payment details. Some open a practice sign-in page, which never sends what you type.",
  "After a click, the family reviews the clues without shame or punishment.",
  "Anyone can stop practice emails themselves, from the heads-up email or any practice email.",
];
const prefMessages: Record<string, string> = { saved: "Settings saved.", name: "Use letters only for your first name, up to 40 characters.", zone: "That time zone wasn't recognized. Use a name like America/Chicago." };
const commonZones = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Australia/Sydney"];

export default async function HouseholdPage({ searchParams }: { searchParams: Promise<{ prefs?: string }> }) {
  const session = await auth(); if (!session?.user?.id) redirect("/login");
  const household = await getHousehold(session.user.id); if (!household) redirect("/login");
  const [members, preferences, { prefs }] = await Promise.all([getMembers(session.user.id), getDrillPreferences(session.user.id), searchParams]);
  return <section><span className="eyebrow">Organizer tool</span><h1>Household setup</h1>
    <div className="legacy-notice"><div><strong>Manage your household here when you need to.</strong><p>Your assistant is the main way to add family members and send drills. This page is an optional organizer tool.</p></div><Link className="button" href="/docs/bot">See assistant setup →</Link></div>
    <article className="card"><h2>Plain-language terms</h2><ul>{terms.map((term) => <li key={term}>{term}</li>)}</ul>
      {household.status === "active" ? <p className="notice">Agreement active since {new Date(household.activatedAt!).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p> : <form action={activateAgreement}><SubmitButton className="secondary">Agree and activate household</SubmitButton></form>}
    </article>
    <form action={savePreferences} className="card preferences"><h2>Drill settings</h2>
      {prefs && prefMessages[prefs] && <p className="notice" role={prefs === "saved" ? "status" : "alert"}>{prefMessages[prefs]}</p>}
      <label>Your first name<input name="organizerName" defaultValue={preferences.organizerName ?? ""} maxLength={40} autoComplete="given-name" /></label>
      <label>Time zone<input name="timeZone" defaultValue={preferences.timeZone ?? ""} placeholder="America/Chicago" list="time-zones" autoComplete="off" /></label>
      <datalist id="time-zones">{commonZones.map((zone) => <option key={zone} value={zone} />)}</datalist>
      <p className="help">Drills never arrive between 9 p.m. and 8 a.m. in this time zone.</p>
      <p>Choose the topics your assistant may pick for surprise drills.</p>{allCategories.map((category) => <label key={category} className="check"><input type="checkbox" name="category" value={category} defaultChecked={preferences.enabledCategories.includes(category)} />{categoryLabels[category]}</label>)}
      <label className="check"><input type="checkbox" name="smsPreview" defaultChecked={preferences.smsPreview} />Show optional SMS previews</label>
      <SubmitButton className="secondary" pendingLabel="Saving...">Save settings</SubmitButton></form>
    {preferences.smsPreview && <article className="card sms-preview"><span className="eyebrow">PRACTICE SMS PREVIEW</span><h2>How a text lure looks</h2><div className="sms-bubble">{scenarios.find((item) => item.smsBody)?.smsBody} <u>family.example/p/example</u></div><small>Preview only. Family Drill does not send texts.</small></article>}
    <h2 className="section-title">Household members</h2>
    {members.length ? <div className="member-list">{members.map((member) => <article className="member" key={member.id}><b>{member.name}{member.relationship ? ` (${member.relationship})` : ""}</b><span>{member.email}</span>{member.stoppedBy === "member" ? <span className="tag">Stopped practice emails</span> : member.stoppedBy === "organizer" ? <span className="tag">Paused by you</span> : null}</article>)}</div> : <p className="help">No one yet. Add family members here or by telling your assistant.</p>}
    <AddMemberForm />
    <p><Link href="/admin">Continue to drill controls and reports →</Link></p>
  </section>;
}
