import { notFound } from "next/navigation";
import { brands } from "../../../lib/brands";
import { logoPath } from "../../../lib/email-assets";
import { findAttempt, scenarios } from "../../../lib/store";
import { RevealBeacon } from "../../d/[token]/reveal-beacon";
import { submitPortal } from "./actions";
import { PracticeSignIn } from "./practice-form";

export const metadata = { title: "Practice sign-in | Family Drill", robots: { index: false } };

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, attempt = await findAttempt(token);
  if (!attempt) notFound();
  const scenario = scenarios.find((item) => item.id === attempt.scenarioId);
  if (!scenario?.portalStage) notFound();
  const brand = brands[scenario.brandId];
  return <section className="portal-wrap"><RevealBeacon token={token} />
    <div className="practice-chrome"><b>PRACTICE SIMULATION</b><span>This practice page notes that it was opened and whether you press Sign in. What you type never leaves your device.</span></div>
    <div className="portal-card" style={{ "--portal": brand.primary, "--portal-accent": brand.accent } as React.CSSProperties}>
      <img src={logoPath(scenario.brandId)} alt={brand.name} width={brand.logo.width} height={brand.logo.height} className="portal-logo" />
      <h1>Welcome back</h1><p>Sign in to continue.</p>
      <PracticeSignIn action={submitPortal.bind(null, token)} />
      <small>{brand.name} is an invented organization. It exists only for this practice.</small>
    </div>
  </section>;
}
