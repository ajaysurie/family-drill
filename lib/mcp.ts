import { authenticateBot } from "./store";
import { botTools, callBotTool } from "./bot-tools";
import { appBaseUrl } from "./email-assets";
import { corsHeaders } from "./oauth";
import { handleMessage, rpcError, type JsonRpcMessage, type McpServer } from "./mcp-protocol";

export const MCP_INSTRUCTIONS = "Family Drill sends a household safe, fictional scam-practice emails so relatives learn to spot real scams. Call get_status first and follow its nextSteps. Only add people the organizer says agreed to practice. Never reveal upcoming drills to recipients. If anyone asks to stop, set receivingDrills to false with update_member right away, or call pause_drills. After a click, coach kindly with get_drill. Celebrate reports with record_report. The full guide is at /agent.md.";

export async function handleMcpRequest(request: Request, token: string | null) {
  const bot = await authenticateBot(token);
  if (!bot) return Response.json(rpcError(null, -32001, "Unauthorized: use the install code from your Family Drill install page.").body, { status: 401, headers: { ...corsHeaders, "WWW-Authenticate": `Bearer resource_metadata="${appBaseUrl()}/.well-known/oauth-protected-resource"` } });
  let payload: unknown;
  try { payload = await request.json(); } catch { return Response.json(rpcError(null, -32700, "Parse error").body, { status: 400, headers: corsHeaders }); }
  const server: McpServer = { instructions: MCP_INSTRUCTIONS, tools: botTools, callTool: (name, args) => callBotTool(name, bot.organizerId, args) };
  const messages = (Array.isArray(payload) ? payload : [payload]) as JsonRpcMessage[];
  const requests = messages.filter((message) => message && typeof message === "object" && "method" in message && message.id !== undefined);
  if (!requests.length) return new Response(null, { status: 202, headers: corsHeaders });
  const replies = await Promise.all(requests.map((message) => handleMessage(message, request.headers, server)));
  // Batches only exist in legacy MCP, where every reply is a 200.
  if (Array.isArray(payload)) return Response.json(replies.map((item) => item.body), { headers: corsHeaders });
  return Response.json(replies[0].body, { status: replies[0].status, headers: corsHeaders });
}

export const mcpMethodNotAllowed = () => new Response("Family Drill's MCP server accepts JSON-RPC over POST only.", { status: 405, headers: { ...corsHeaders, Allow: "POST" } });
export const mcpPreflight = () => new Response(null, { status: 204, headers: corsHeaders });
