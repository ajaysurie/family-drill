"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

// Marks the link for the page being viewed, so the menus show where you are.
export function NavLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const pathname = usePathname();
  const path = href.split("#")[0];
  const current = path !== "/" && (pathname === path || pathname.startsWith(`${path}/`));
  return <Link href={href} className={className} aria-current={current ? "page" : undefined}>{children}</Link>;
}
