import Link from "next/link";
import { BOT_INSTALL_URL } from "../../../lib/bot-install";

export const metadata = { title: "Hosted or self-hosted | Family Drill", description: "Use the hosted Family Drill service, or run your own copy of the open-source app." };

export default function StartDocsPage() { return <>
  <span className="eyebrow">Hosted or self-hosted</span><h1>Pick where Family Drill runs.</h1>
  <p className="lede">The hosted service is the easy way. You can also run your own copy for free.</p>
  <div className="doc-options">
    <section><b>01 · Hosted</b><h2>Sign in and connect</h2><p>Sign in with your email, then connect your assistant. We run the servers and send the email.</p><Link className="text-link" href="/login">Sign in →</Link><br /><Link className="text-link" href="/docs/bot">See assistant setup →</Link>{BOT_INSTALL_URL && <><br /><a className="text-link" href={BOT_INSTALL_URL}>Open the Family Drill bot for Grok →</a></>}</section>
    <section><b>02 · Self-host</b><h2>Run it on your domain</h2><p>Clone the MIT-licensed app, deploy it on your own domain, and connect your own email service. Your assistant then connects to your copy instead. The README on GitHub has the steps.</p><a className="text-link" href="https://github.com/ajaysurie/family-drill">Clone the repository ↗</a></section>
  </div>
  <div className="callout"><strong>Tell your family first.</strong> Practice works best when everyone knows it might happen, just not when. Your assistant can send each person a friendly heads-up email that also teaches the {"4\u2011question"} scam check.</div>
  <h2>What happens after a click?</h2><p>The practice link opens a short lesson that points out the clues in that email. Some links open a practice sign-in page first, but what someone types there never leaves their device. Family Drill never collects passwords, Social Security numbers, card numbers, or other secrets. <Link href="/examples">Preview every practice email →</Link></p>
  </>; }
