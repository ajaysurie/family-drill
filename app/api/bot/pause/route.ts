import { requireBotToken } from "../../../../lib/bot-auth";
import { pauseHousehold } from "../../../../lib/store";

// Pausing also cancels drills already queued with the email provider, the same as the pause_drills tool.
export async function POST(request: Request) {
  const auth = await requireBotToken(request); if ("response" in auth) return auth.response;
  const { install, cancelled, notCancelled } = await pauseHousehold(auth.bot.organizerId);
  return Response.json({ ...install, cancelledDrills: cancelled, ...(notCancelled.length && { notCancelled }) });
}
