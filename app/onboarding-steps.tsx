import Link from "next/link";
import type { ReactNode } from "react";

const onboardingSteps: [string, ReactNode][] = [
  ["Sign in with your email", <><Link href="/login">Enter your email</Link> and tap the link we send you. You&apos;ll land on your setup page.</>],
  ["Connect your AI assistant", "Add Family Drill in your assistant's connector settings, sign in, and choose Allow. Your setup page shows the steps for each assistant."],
  ["Choose who practices", "Tell your assistant each person's name and email. That's how you add family. It can send each one a friendly heads-up first."],
  ["Drills arrive as a surprise", "Your assistant sends the drills. They look like real emails from invented companies, arrive days apart, and never come at night."],
  ["A click opens a lesson", "The lesson points out the clues in that email."],
  ["Celebrate the catches", "When someone spots one and tells you, your assistant records the win. Ask it how everyone is doing any time."],
];

export function OnboardingSteps() {
  return <ol className="numbered">
    {onboardingSteps.map(([title, copy], index) => <li key={title}>
      <span>{index + 1}</span><div><strong>{title}</strong><p>{copy}</p></div>
    </li>)}
  </ol>;
}
