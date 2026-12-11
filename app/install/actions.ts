"use server";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { isValidTimeZone } from "../../lib/drill-planning";
import { setDetectedTimeZone, verifyInstall } from "../../lib/store";

export async function replaceInstallCode() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  await verifyInstall(session.user.id, true);
  redirect("/install?replaced=1");
}

// Saves the browser's time zone only when the household has none yet, so quiet hours work from day one.
export async function saveDetectedTimeZone(timeZone: string) {
  const session = await auth();
  if (!session?.user?.id || typeof timeZone !== "string" || !isValidTimeZone(timeZone)) return;
  await setDetectedTimeZone(session.user.id, timeZone);
}
