import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "../../../auth";
import { describeRedirect, parseAuthorizeRequest } from "../../../lib/oauth";
import { SubmitButton } from "../../submit-button";
import { decide } from "./actions";

export const metadata = { title: "Connect an assistant | Family Drill", robots: { index: false } };

const PASSED = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource"];

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const parsed = await parseAuthorizeRequest(params);
  if ("error" in parsed) {
    return <section className="card login"><span className="eyebrow">Connection problem</span><h1>We couldn&apos;t connect that assistant.</h1><p>{parsed.error}</p><p><Link href="/install">Go to your setup page</Link></p></section>;
  }
  const session = await auth();
  const here = `/oauth/authorize?${new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined)).toString()}`;
  if (!session?.user?.email) redirect(`/login?next=${encodeURIComponent(here)}`);
  const { clientName, redirectUri } = parsed.request;
  return <section className="card login consent">
    <span className="eyebrow">Signed in as {session.user.email}</span>
    <h1>Connect &ldquo;{clientName}&rdquo; to Family Drill?</h1>
    <p>This assistant will be able to add and remove family members, choose practice topics, send practice emails, and see how each one went. It never sees anyone&apos;s passwords or inbox, and it can only send Family Drill&apos;s built-in practice emails.</p>
    <p>Connecting confirms that everyone you add has agreed to occasional practice emails. Anyone can stop them from any practice email. <Link href="/docs/safety">Read the rules</Link></p>
    <p className="help">The name above is the one the assistant gave itself. After you choose, you&apos;ll go back to <b>{describeRedirect(redirectUri)}</b>. If you didn&apos;t just add a connector in your assistant, choose Cancel. To disconnect later, use Replace code on your setup page.</p>
    <form action={decide}>
      {PASSED.map((key) => params[key] !== undefined && <input key={key} type="hidden" name={key} value={params[key]} />)}
      <div className="actions"><SubmitButton name="decision" value="allow" pendingLabel="Connecting...">Allow</SubmitButton><SubmitButton name="decision" value="deny" className="secondary">Cancel</SubmitButton></div>
    </form>
  </section>;
}
