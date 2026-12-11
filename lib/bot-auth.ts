import { authenticateBot } from "./store";

export function tokenFromRequest(request: Request) {
  const authorization = request.headers.get("authorization");
  return authorization?.startsWith("Bearer ") ? authorization.slice(7) : request.headers.get("x-family-drill-token");
}

// The error strings are the original bot contract's, kept so existing bots keep working; the hints are new.
export const unauthorized = () => Response.json({ error: "Unauthorized", hint: "The install code is missing, wrong, or was replaced. Ask the organizer to sign in again through the connector, or to copy the current code from the Family Drill setup page." }, { status: 401 });
export const invalidJson = () => Response.json({ error: "Invalid JSON", hint: "Send a JSON object as the body, such as {}." }, { status: 400 });

export async function requireBotToken(request: Request) {
  const bot = await authenticateBot(tokenFromRequest(request));
  return bot ? { bot } : { response: unauthorized() };
}
