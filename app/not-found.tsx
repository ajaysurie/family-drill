import Link from "next/link";

export const metadata = { title: "Page not found | Family Drill" };

export default function NotFound() {
  return <section className="card not-found"><h1>We couldn&apos;t find that page.</h1><p>The link may be old, or the page may have moved.</p><p className="actions"><Link className="button" href="/">Home</Link><Link className="button secondary" href="/examples">Practice emails</Link></p></section>;
}
