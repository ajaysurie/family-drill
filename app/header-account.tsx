"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { logOut } from "./login/actions";
import { NavLink } from "./nav-link";

// Pages that only signed-in organizers can open, so their header starts signed in.
const organizerPages = ["/install", "/household", "/admin"];

// The header's account links. The layout stays static so public pages are served from the cache, which means
// the session is checked here, after the page loads. Visitors see the signed-out links (children) at once.
export function HeaderAccount({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<"checking" | "in" | "out">(() => organizerPages.some((page) => pathname.startsWith(page)) ? "in" : "checking");
  // Runs on load and on each navigation. Signing in always ends in a full page load, so only a header that may be
  // signed in needs checking again, for example after a page's own Sign out button.
  useEffect(() => {
    if (status === "out") return;
    let current = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((session) => { if (current) setStatus(session?.user ? "in" : "out"); })
      .catch(() => {});
    return () => { current = false; };
  }, [pathname]);
  if (status !== "in") return children;
  return <><form action={logOut} onSubmit={() => setStatus("out")}><button className="nav-link-button">Sign out</button></form><NavLink className="nav-cta" href="/install">Your setup</NavLink></>;
}
