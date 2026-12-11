import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { appBaseUrl } from "../../lib/email-assets";
import { safeNext } from "../../lib/safe-next";
import { SubmitButton } from "../submit-button";
import { requestMagicLink } from "./actions";

export const metadata: Metadata = { title: "Sign in | Family Drill", description: "Organizers sign in with a one-time email link to connect their AI assistant." };

// Auth.js sends sign-in failures here as ?error=<code>.
const errorMessage = (code?: string) => !code ? null : code === "Verification"
  ? "That sign-in link has expired or was already used. Enter your email and we'll send a new one."
  : "We couldn't sign you in. Please try again in a minute.";

// Keeps only the path of ?next, or of the absolute ?callbackUrl that gated pages send. The URL parser turns "/\host"
// into "//host", which safeNext then refuses, so a crafted link can't bounce a signed-in organizer to another site.
function pathOnly(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value, appBaseUrl());
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return undefined;
  }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; callbackUrl?: string; error?: string }> }) {
  const params = await searchParams;
  const next = safeNext(pathOnly(params.next ?? params.callbackUrl));
  if (await auth()) redirect(next);
  const error = errorMessage(params.error);
  return <section className="card login"><span className="eyebrow">Organizer sign in</span><h1>Sign in to connect your assistant.</h1>
    {error ? <p className="form-error" role="alert">{error}</p> : <p>Enter your email and we&apos;ll send a one-time sign-in link. Household members do not need accounts.</p>}
    <form action={requestMagicLink}><input type="hidden" name="next" value={next} /><label>Email address<input type="email" name="email" autoComplete="email" required /></label><SubmitButton pendingLabel="Sending link...">Send sign-in link</SubmitButton></form>
    <p className="help">The link expires after 24 hours. If you did not request one, you can ignore the email.</p>
  </section>;
}
