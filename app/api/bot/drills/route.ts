import { invalidJson, requireBotToken } from "../../../../lib/bot-auth";
import { callBotTool, runBotTool } from "../../../../lib/bot-tools";

export async function GET(request: Request) {
  const auth = await requireBotToken(request); if ("response" in auth) return auth.response;
  return runBotTool("list_drills", auth.bot.organizerId, { memberId: new URL(request.url).searchParams.get("memberId") ?? undefined, limit: 100 });
}

// The original bot contract: the body is optional, a sendAt without a zone means UTC (as it did before
// zones were required), an Idempotency-Key header makes retries safe, and the response keeps revealPath. revealPath
// points at the public preview, never the relative's own link, which would let the organizer's agent
// record clicks or undo a stop the relative made themselves.
export async function POST(request: Request) {
  const auth = await requireBotToken(request); if ("response" in auth) return auth.response;
  const raw = await request.text();
  let body: Record<string, unknown> = {};
  if (raw.trim()) {
    try { body = JSON.parse(raw); } catch { return invalidJson(); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "invalid_request", hint: "The body must be a JSON object." }, { status: 400 });
  }
  if (typeof body.sendAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(body.sendAt.trim())) body = { ...body, sendAt: `${body.sendAt.trim()}Z` };
  const key = request.headers.get("idempotency-key");
  const { status, body: result } = await callBotTool("send_drill", auth.bot.organizerId, { ...body, ...(key && body.idempotencyKey === undefined && { idempotencyKey: key }) });
  const drillId = (result as { drillId?: string }).drillId;
  // The original contract answered an unknown member with 400; the tools API uses 404.
  if ((result as { error?: string }).error === "member_not_found") return Response.json(result, { status: 400 });
  if (status >= 300 || !drillId) return Response.json(result, { status });
  const scenarioId = (result as { scenarioId?: string }).scenarioId;
  return Response.json({ ...(result as object), ...(scenarioId && { revealPath: `/examples/${scenarioId}` }) }, { status });
}
