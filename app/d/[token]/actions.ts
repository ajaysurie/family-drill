"use server";
import { redirect } from "next/navigation";
import { optOutByDrillToken, recordLureOpened, recordReveal, restartByDrillToken } from "../../../lib/store";

export async function confirm(token: string) {
  await recordLureOpened(token);
  redirect(`/d/${token}?confirmed=1`);
}

// Called from the browser after the lesson renders. Link scanners and previews that don't run scripts
// never reach this. The page tells the reader that opening it is noted.
export async function markRevealed(token: string) {
  await recordReveal(token);
}

export async function stopDrills(token: string) {
  await optOutByDrillToken(token);
  redirect(`/d/${token}?stopped=1`);
}

// Only undoes a stop this person made themselves.
export async function restartDrills(token: string) {
  await restartByDrillToken(token);
  redirect(`/d/${token}?restarted=1`);
}
