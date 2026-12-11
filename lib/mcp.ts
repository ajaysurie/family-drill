import { authenticateBot } from "./store";
import { botTools, callBotTool } from "./bot-tools";
import { appBaseUrl } from "./email-assets";
import { corsHeaders } from "./oauth";
import { handleMessage, rpcError, type JsonRpcMessage, type McpServer } from "./mcp-protocol";

export const mcpInstructions = () => `Family Drill sends one household safe, fictional scam-practice emails so relatives learn to spot real scams. Call get_status first and follow its nextSteps; resolve words like "tomorrow" against its householdNow. Only add the organizer's own family or people who live with them, and only after each person agreed; decline neighbors, friends, coworkers and anyone who hasn't agreed. Never reveal upcoming drills to recipients. If anyone asks to stop, call stop_member right away (or pause_drills for everyone). A person who stopped practice emails themselves can only restart them from the link in any Family Drill email they got; you and the organizer can't. After a click, coach kindly with get_drill. Celebrate reports with record_report. Pass an idempotencyKey to send_drill so a retry never sends twice. The full guide is at ${appBaseUrl()}/agent.md.`;
const MAX_BATCH = 10;

// pathCode is set for /api/mcp/<code>, whose own metadata URL names that exact resource (RFC 9728 section 3.3).
export async function handleMcpRequest(request: Request, token: string | null, pathCode?: string) {
  const bot = await authenticateBot(token);
  const metadata = `${appBaseUrl()}/.well-known/oauth-protected-resource${pathCode === undefined ? "" : `/api/mcp/${encodeURIComponent(pathCode)}`}`;
  if (!bot) return Response.json(rpcError(null, -32001, "Unauthorized: the install code is missing, wrong, or was replaced. Sign in again through the connector, or use the current code from the Family Drill setup page.").body, { status: 401, headers: { ...corsHeaders, "WWW-Authenticate": `Bearer resource_metadata="${metadata}"` } });
  let payload: unknown;
  try { payload = await request.json(); } catch { return Response.json(rpcError(null, -32700, "Parse error").body, { status: 400, headers: corsHeaders }); }
  const server: McpServer = { instructions: mcpInstructions(), tools: botTools, callTool: (name, args) => callBotTool(name, bot.organizerId, args) };
  const messages = (Array.isArray(payload) ? payload : [payload]) as JsonRpcMessage[];
  if (Array.isArray(payload) && (!messages.length || messages.length > MAX_BATCH)) return Response.json(rpcError(null, -32600, `Invalid Request: send between 1 and ${MAX_BATCH} messages per batch`).body, { status: 400, headers: corsHeaders });
  // Notifications (no id) get no reply; anything else that isn't a request is an invalid request.
  const isObject = (message: unknown): message is JsonRpcMessage => Boolean(message) && typeof message === "object" && !Array.isArray(message);
  const requests = messages.filter((message) => !isObject(message) || message.id !== undefined || typeof message.method !== "string");
  if (!requests.length) return new Response(null, { status: 202, headers: corsHeaders });
  // Batch entries run one at a time so household limits see each earlier call.
  const replies = [];
  for (const message of requests) replies.push(await handleMessage(message, request.headers, server));
  // Batches only exist in legacy MCP, where every reply is a 200.
  if (Array.isArray(payload)) return Response.json(replies.map((item) => item.body), { headers: corsHeaders });
  return Response.json(replies[0].body, { status: replies[0].status, headers: corsHeaders });
}

export const mcpMethodNotAllowed = () => new Response("Family Drill's MCP server accepts JSON-RPC over POST only.", { status: 405, headers: { ...corsHeaders, Allow: "POST" } });
export const mcpPreflight = () => new Response(null, { status: 204, headers: corsHeaders });
