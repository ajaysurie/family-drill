"use server";
import { redirect } from "next/navigation";
import { memberIdFromStopToken } from "../../../lib/stop-link";
import { optOutByMemberId } from "../../../lib/store";

export async function stopFromLink(token: string) {
  const memberId = memberIdFromStopToken(token);
  if (memberId) await optOutByMemberId(memberId);
  redirect(`/stop/${token}?stopped=1`);
}
