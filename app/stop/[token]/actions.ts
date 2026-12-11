"use server";
import { redirect } from "next/navigation";
import { memberIdFromStopToken } from "../../../lib/stop-link";
import { optOutByMemberId, restartByMemberId } from "../../../lib/store";

export async function stopFromLink(token: string) {
  const memberId = memberIdFromStopToken(token);
  if (memberId) await optOutByMemberId(memberId);
  redirect(`/stop/${token}?stopped=1`);
}

// Only undoes a stop this person made themselves.
export async function restartFromLink(token: string) {
  const memberId = memberIdFromStopToken(token);
  if (memberId) await restartByMemberId(memberId);
  redirect(`/stop/${token}?restarted=1`);
}
