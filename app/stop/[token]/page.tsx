import Link from "next/link";
import { memberIdFromStopToken } from "../../../lib/stop-link";
import { getStopContext } from "../../../lib/store";
import { SubmitButton } from "../../submit-button";
import { restartFromLink, stopFromLink } from "./actions";

export const metadata = { title: "Stop practice emails | Family Drill", robots: { index: false } };

// Linked from the heads-up email. Opening it changes nothing; only the buttons stop or restart practice
// emails, so a mail scanner that follows the link can't change anything by accident.
export default async function StopPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ restarted?: string }> }) {
  const [{ token }, { restarted }] = await Promise.all([params, searchParams]);
  const memberId = memberIdFromStopToken(token), context = memberId ? await getStopContext(memberId) : undefined;
  if (!context) return <section className="card login"><span className="eyebrow">Practice emails</span><h1>This link no longer works.</h1><p>You aren&apos;t on a Family Drill practice list, or you were removed from it. Either way, you won&apos;t get practice emails.</p><p><Link href="/learn">Learn the 4-question scam check →</Link></p></section>;
  const Organizer = context.organizerName ?? "Your family organizer", organizer = context.organizerName ?? "your family organizer";
  if (context.stoppedBy === "member") return <section className="card login">
    <span className="eyebrow">Practice emails stopped</span>
    <h1>You won&apos;t get any more practice emails.</h1>
    <p>{Organizer} will see that you stopped them. Only you can turn them back on.</p>
    <form action={restartFromLink.bind(null, token)}><SubmitButton className="secondary" pendingLabel="Turning back on...">Turn practice emails back on</SubmitButton></form>
    <p><Link href="/learn">Learn the 4-question scam check →</Link></p>
  </section>;
  if (context.stoppedBy === "organizer") return <section className="card login"><span className="eyebrow">Practice emails</span><h1>Practice emails are paused for you.</h1><p>{Organizer} paused them. You won&apos;t get any until they turn them back on.</p></section>;
  return <section className="card login">
    <span className="eyebrow">Practice emails</span>
    {restarted && <p className="notice" role="status">Practice emails are back on. Thanks for practicing!</p>}
    <h1>Stop practice emails from {organizer}&apos;s household?</h1>
    <p>Practice emails are safe, made-up scam emails that help your family learn to spot real ones. If you&apos;d rather not get them, stop them here. {Organizer} will see that you stopped them, and only you can turn them back on.</p>
    <form action={stopFromLink.bind(null, token)}><SubmitButton pendingLabel="Stopping...">Stop practice emails</SubmitButton></form>
  </section>;
}
