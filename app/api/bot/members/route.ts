import { requireBotToken } from "../../../../lib/bot-auth";
import { runBotTool } from "../../../../lib/bot-tools";
export async function GET(request: Request) { const auth = await requireBotToken(request); if ("response" in auth) return auth.response; return runBotTool("list_members", auth.bot.organizerId, {}); }
// Bots built on the original contract send { name, email } after the organizer names a relative, under the
// household agreement, so agreed defaults to true here. The tools API asks for it explicitly.
export async function POST(request: Request) { const auth = await requireBotToken(request); if ("response" in auth) return auth.response; let body: unknown; try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); } if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "invalid_request", hint: "The body must be a JSON object." }, { status: 400 }); return runBotTool("add_member", auth.bot.organizerId, { agreed: true, ...body }); }
