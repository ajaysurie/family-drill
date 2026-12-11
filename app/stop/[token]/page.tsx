import Link from "next/link";
import { memberIdFromStopToken } from "../../../lib/stop-link";
import { getStopContext } from "../../../lib/store";
import { SubmitButton } from "../../submit-button";
import { stopFromLink } from "./actions";

export const metadata = { title: "Stop practice emails | Family Drill", robots: { index: false } };

// Linked from the heads-up email. Opening it changes nothing; only the button stops practice emails,
// so a mail scanner that follows the link can't stop them by accident.
export default async function StopPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const memberId = memberIdFromStopToken(token), context = memberId ? await getStopContext(memberId) : undefined;
  if (!context) return <section className="card login"><span className="eyebrow">Practice emails</span><h1>This link no longer works.</h1><p>You aren&apos;t on a Family Drill practice list, or you were removed from it. Either way, you won&apos;t get practice emails.</p><p><Link href="/learn">Learn the 4-question scam check →</Link></p></section>;
  const Organizer = context.organizerName ?? "Your family organizer", organizer = context.organizerName ?? "your family organizer";
  if (context.stoppedBy === "member") return <section className="card login"><span className="eyebrow">Practice emails stopped</span><h1>You won&apos;t get any more practice emails.</h1><p>{Organizer} will see that you stopped them. If you change your mind, you can turn them back on from any practice email you got before.</p><p><Link href="/learn">Learn the 4-question scam check →</Link></p></section>;
  return <section className="card login">
    <span className="eyebrow">Practice emails</span>
    <h1>Stop practice emails from {organizer}&apos;s household?</h1>
    <p>Practice emails are safe, made-up scam emails that help your family learn to spot real ones. If you&apos;d rather not get them, stop them here. {Organizer} will see that you stopped them, and only you can turn them back on.</p>
    <form action={stopFromLink.bind(null, token)}><SubmitButton pendingLabel="Stopping...">Stop practice emails</SubmitButton></form>
  </section>;
}
