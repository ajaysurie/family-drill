import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "../../auth";
import { appBaseUrl } from "../../lib/email-assets";
import { getDrillPreferences, verifyInstall } from "../../lib/store";
import { AssistantSetup } from "../assistant-setup";
import { CopyButton } from "../copy-button";
import { SubmitButton } from "../submit-button";
import { replaceInstallCode } from "./actions";
import { TimeZoneCapture } from "./time-zone";

export const metadata = { title: "Connect your assistant | Family Drill", robots: { index: false } };

export default async function InstallPage({ searchParams }: { searchParams: Promise<{ replaced?: string }> }) {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) redirect("/login");
  const install = await verifyInstall(session.user.id);
  if (!install) notFound();
  const [{ replaced }, preferences] = await Promise.all([searchParams, getDrillPreferences(session.user.id)]);

  return <section className="install-page">
    <TimeZoneCapture needed={!preferences.timeZone} />
    <span className="eyebrow">Signed in as {session.user.email}</span>
    <h1>Connect your assistant.</h1>
    <p className="lede">Your install code links your AI assistant to your family&apos;s practice program. Follow the steps for the assistant you use.</p>
    <p className="help">Connecting turns on your household agreement: everyone you add has agreed to occasional practice emails, every company in them is made up, and anyone can stop them with one tap. <Link href="/docs/safety">Read the rules</Link></p>
    {replaced && <p className="notice" role="status">We made a new code. The old one no longer works, so update your assistant. Paused drills stay paused.</p>}
    <div className="install-code"><span>Install code</span><code>{install.botToken}</code><CopyButton value={install.botToken} /></div>
    <p className="help">Keep this code private. Anyone with it can manage your family&apos;s drills. It stays the same until you replace it.</p>
    <AssistantSetup appUrl={appBaseUrl()} code={install.botToken} />
    <div className="install-footer">
      <p>Next, your assistant will ask for your name, your time zone, and who to add. Relatives never need an account.</p>
      <p><Link href="/learn">How to talk to your family about scams →</Link></p>
      <p className="help">You can also see your family and drills on the web: <Link href="/household">Household</Link> · <Link href="/admin">Drill report</Link></p>
      <form action={replaceInstallCode}><SubmitButton className="secondary" pendingLabel="Replacing...">Replace code</SubmitButton><small className="help">Use this if you shared the code by mistake. It disconnects every assistant using the old code.</small></form>
    </div>
  </section>;
}
