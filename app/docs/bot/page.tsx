import Link from "next/link";
import { appBaseUrl } from "../../../lib/email-assets";
import { BOT_INSTALL_URL } from "../../../lib/bot-install";
import { AssistantSetup } from "../../assistant-setup";
import { OnboardingSteps } from "../../onboarding-steps";

export const metadata = { title: "Connect your assistant | Family Drill", description: "Set up Family Drill with Claude, ChatGPT, Grok or Meta Muse in about five minutes." };

export default function BotDocsPage() {
  return <>
    <span className="eyebrow">Connect your assistant</span>
    <h1>Run Family Drill from one conversation.</h1>
    <p className="lede">Family Drill works with the AI assistant you already use. Sign in once and connect your assistant. Your family doesn&apos;t need to set anything up.</p>
    <p className="actions"><Link className="button" href="/login">Sign in to start →</Link>{BOT_INSTALL_URL && <a className="button secondary" href={BOT_INSTALL_URL}>Open the Grok bot</a>}</p>

    <h2>The easy path</h2>
    <OnboardingSteps />

    <h2>Steps for your assistant</h2>
    <p>After you sign in, your setup page shows these same steps.</p>
    <AssistantSetup appUrl={appBaseUrl()} />

    <h2>What to say to your assistant</h2>
    <ul className="prompt-list">
      <li>&quot;Add my mom Ruth, ruth@example.com, and send her the heads-up email.&quot;</li>
      <li>&quot;Send one surprise drill to whoever is due.&quot;</li>
      <li>&quot;Skip the school emails, we don't have kids at home.&quot;</li>
      <li>&quot;Dad just told me about a weird toll email. Count it as a catch!&quot;</li>
      <li>&quot;How is everyone doing this month?&quot;</li>
      <li>&quot;Pause everything until after the holidays.&quot;</li>
    </ul>

    <h2>Safety</h2>
    <p>Every drill uses a fictional organization, never a real brand or sender identity, and Family Drill never collects passwords, card numbers, or other secrets. A practice sign-in page never sends what someone types. Your assistant follows the same <Link href="/docs/safety">safety rules</Link>.</p>
  </>;
}
