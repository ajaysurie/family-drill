import { notFound } from "next/navigation";
import { appBaseUrl } from "../../../lib/email-assets";
import { drillSender } from "../../../lib/mail";
import { getRevealContext, hasLureEngagement, stopStateByDrillToken } from "../../../lib/store";
import { CluesList, EmailReplica, NextTime, lessonClues } from "../../lesson";
import { SubmitButton } from "../../submit-button";
import { confirm, restartDrills, stopDrills } from "./actions";
import { RevealBeacon } from "./reveal-beacon";

export const metadata = { title: "This was a practice email | Family Drill", robots: { index: false } };

export default async function DrillPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ confirmed?: string; submitted?: string; stopped?: string; restarted?: string }> }) {
  const { token } = await params; const context = await getRevealContext(token);
  if (!context) notFound();
  const { attempt, scenario, memberName, organizerName } = context;
  // Sentence-start and mid-sentence forms, so a missing name never reads "your family organizer set up...".
  const Organizer = organizerName ?? "Your family organizer", organizer = organizerName ?? "your family organizer";
  const query = await searchParams;
  const [stoppedBy, confirmed] = await Promise.all([stopStateByDrillToken(token), hasLureEngagement(attempt.id)]);
  const sender = drillSender(), clues = lessonClues(scenario, sender, new URL(appBaseUrl()).host);
  return <section className="reveal">
    <RevealBeacon token={token} />
    <div className="reveal-banner"><span aria-hidden>✓</span><div><span className="eyebrow">This was a family drill</span><p>Nothing bad happened. Family Drill only notes that this practice link was opened, and it never asks for passwords or card numbers.</p></div></div>
    <h1>Phew, {memberName}. That one was practice.</h1>
    <p className="lede">{Organizer} set up practice emails like this so your family gets better at spotting scams. The company is made up. Real scammers send emails that look like it, so here&apos;s what gave this one away.</p>
    {query.submitted && <p className="notice">You pressed Sign in on a practice page. Nothing you typed left your device. On a real scam page, that is how scammers steal passwords.</p>}
    <div className="reveal-grid">
      <EmailReplica scenario={scenario} sender={sender} />
      <div><h2>What gave it away</h2><CluesList clues={clues} /></div>
    </div>
    <NextTime />
    <section className="lesson-block confirm-card">
      {stoppedBy ? null : confirmed || query.confirmed === "1" ? <p className="notice" role="status">Thanks! {Organizer} will see that you clicked this one, so you can practice together.</p> : <form action={confirm.bind(null, token)}>
        <h2>Help {organizer} see what&apos;s working</h2>
        <p>Did you get here by clicking the link in the email? Letting them know isn&apos;t a test of you. It helps them choose what to practice next.</p>
        <SubmitButton>Yes, I clicked the link in the email</SubmitButton>
        <small className="help">Opening this page lets {organizer} know the link was opened. This button tells them you clicked it yourself.</small>
      </form>}
      {stoppedBy === "member" ? <form action={restartDrills.bind(null, token)} className="stop-form">
        <p className="notice" role="status">You won&apos;t get any more practice emails from {organizer}&apos;s household. {Organizer} will see that you stopped them.</p>
        <p className="help">Changed your mind? Only you can turn them back on.</p>
        <SubmitButton className="secondary">Turn practice emails back on</SubmitButton>
      </form> : stoppedBy === "organizer" ? <p className="notice stop-form" role="status">{Organizer} has paused practice emails for you.</p> : <form action={stopDrills.bind(null, token)} className="stop-form">
        {query.restarted && <p className="notice" role="status">Practice emails are back on. Thanks for practicing!</p>}
        <p className="help">Don&apos;t want practice emails? You can stop them yourself. {Organizer} will see that you stopped them, and only you can turn them back on.</p>
        <SubmitButton className="secondary" pendingLabel="Stopping...">Stop practice emails</SubmitButton>
      </form>}
      <p className="help">Drill sent {new Date(attempt.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.</p>
    </section>
  </section>;
}
