"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

// Disables itself while its form submits, so a double click can't send two practice emails.
export function SubmitButton({ children, pendingLabel, className, name, value }: { children: ReactNode; pendingLabel?: string; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} name={name} value={value} disabled={pending} aria-disabled={pending}>{pending && pendingLabel ? pendingLabel : children}</button>;
}
