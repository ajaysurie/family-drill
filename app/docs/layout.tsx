import { NavLink } from "../nav-link";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <div className="docs-shell"><aside><span className="eyebrow">Documentation</span><nav aria-label="Documentation"><NavLink href="/docs/bot">Connect your assistant</NavLink><NavLink href="/docs/start">Hosted or self-hosted</NavLink><NavLink href="/learn">Teach your family</NavLink><NavLink href="/examples">Practice emails</NavLink><NavLink href="/docs/safety">Safety rules</NavLink><NavLink href="/docs/privacy">Privacy</NavLink><NavLink href="/docs/contact">Contact</NavLink></nav></aside><article className="docs-content">{children}</article></div>;
}
