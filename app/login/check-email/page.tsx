import Link from "next/link";

export const metadata = { title: "Check your email | Family Drill", description: "Your Family Drill sign-in link is on its way.", robots: { index: false } };

export default function CheckEmailPage() { return <section className="card login"><span className="eyebrow">Organizer sign in</span><h1>Check your email.</h1><p>We sent a sign-in link to your email. It can take a minute, so check spam too.</p><p className="actions"><Link className="button secondary" href="/login">Send a new link</Link></p></section>; }
