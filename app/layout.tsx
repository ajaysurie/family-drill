import type { Metadata } from "next";
import { DM_Sans, Manrope } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { auth } from "../auth";
import { appBaseUrl } from "../lib/email-assets";
import { logOut } from "./login/actions";
import { NavLink } from "./nav-link";
import "./styles.css";

// Served from this site, so pages (including relatives' lesson pages) make no requests to Google Fonts.
const bodyFont = DM_Sans({ subsets: ["latin"] });
const displayFont = Manrope({ subsets: ["latin"] });
// Only each font's own name: symbols the fonts lack, such as arrows, keep coming from the system font, not an Arial stand-in.
const fontVariables = { "--font-body": bodyFont.style.fontFamily.split(",")[0], "--font-display": displayFont.style.fontFamily.split(",")[0] } as React.CSSProperties;

const description = "Your AI assistant sends your family safe, surprise scam-practice emails. Every company is invented, Family Drill never collects passwords or card numbers, and a click opens a short lesson.";

export const metadata: Metadata = {
  metadataBase: new URL(appBaseUrl()),
  title: "Family Drill | Practice the scam before the real one hits",
  description,
  // No title or description here, so each page's own title and description fill its share card.
  openGraph: { siteName: "Family Drill", type: "website" },
  twitter: { card: "summary_large_image" },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  return <html lang="en" style={fontVariables}><body>
    <header><Link href="/" className="brand"><Image src="/brand/house-icon.svg" alt="" width={34} height={34} /> Family Drill</Link><nav aria-label="Main navigation"><NavLink href="/#how">How it works</NavLink><NavLink href="/examples">Practice emails</NavLink><NavLink href="/learn">Teach your family</NavLink>{session?.user
      ? <><form action={logOut}><button className="nav-link-button">Sign out</button></form><NavLink className="nav-cta" href="/install">Your setup</NavLink></>
      : <><NavLink href="/login">Organizer sign in</NavLink><NavLink className="nav-cta" href="/docs/bot">Get started</NavLink></>}</nav></header>
    <main>{children}</main>
    <footer><Link href="/" className="brand"><Image src="/brand/house-icon.svg" alt="" width={34} height={34} /> Family Drill</Link><p>Safe, surprise scam practice for your family.</p><nav aria-label="Footer navigation"><Link href="/docs/bot">Connect your assistant</Link><Link href="/learn">Teach your family</Link><Link href="/docs/safety">Safety</Link><Link href="/docs/privacy">Privacy</Link><Link href="/docs/contact">Contact</Link><a href="https://github.com/ajaysurie/family-drill">GitHub</a></nav><small>MIT licensed. Fictional practice only. No credentials collected.</small></footer>
    <Analytics />
    <SpeedInsights />
  </body></html>;
}
