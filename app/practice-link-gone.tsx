import Link from "next/link";

// Shown when a link from a practice email no longer opens its lesson, so a relative never meets a bare error.
export function PracticeLinkGone() {
  return <section className="card not-found"><span className="eyebrow">Practice email</span><h1>This practice link has expired or was removed.</h1><p>Links in Family Drill emails only ever open a short lesson, so nothing bad happened. Someone in your family set up these practice emails to help everyone spot scams.</p><p className="actions"><Link className="button" href="/learn">Learn the warning signs →</Link></p></section>;
}
