// MCP over stateless Streamable HTTP, for both protocol eras:
// - modern (2026-07-28): no handshake; every request carries its version in params._meta and mirrors
//   it, the method and the tool name into MCP-Protocol-Version, Mcp-Method and Mcp-Name headers.
// - legacy (2024-11-05 to 2025-11-25): an initialize handshake, then plain requests.
// Each request is answered on its own, so no session state is kept for either era.
export const MODERN_VERSIONS = ["2026-07-28"];
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSION_META = "io.modelcontextprotocol/protocolVersion";
const SERVER_INFO = { name: "family-drill", title: "Family Drill", version: "1.0.0" };

export type JsonRpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
export type ToolHints = { readOnly: boolean; destructive?: boolean; idempotent?: boolean; openWorld?: boolean };
export type McpTool = { name: string; title: string; description: string; inputSchema: unknown } & ToolHints;
export type McpServer = { instructions: string; tools: McpTool[]; callTool: (name: string, args: unknown) => Promise<{ status: number; body: unknown }> };
export type McpReply = { status: number; body: unknown };

const reply = (id: JsonRpcMessage["id"], result: unknown): McpReply => ({ status: 200, body: { jsonrpc: "2.0", id, result } });
export const rpcError = (id: JsonRpcMessage["id"], code: number, message: string, data?: unknown, status = 200): McpReply => ({ status, body: { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined && { data }) } } });

// Each tool states its own hints. Sending email, overwriting settings and cancelling are irreversible,
// so those tools are marked destructive; directories and clients use these to decide when to ask first.
const toolList = (tools: McpTool[]) => tools.map(({ name, title, description, inputSchema, readOnly, destructive, idempotent, openWorld }) => ({ name, title, description, inputSchema, annotations: { title, readOnlyHint: readOnly, destructiveHint: !readOnly && Boolean(destructive), idempotentHint: readOnly || Boolean(idempotent), openWorldHint: Boolean(openWorld) } }));

// 2026-07-28 requires caching hints on discover and list results. The tool list and server
// description are the same for every household, so they are public.
const DISCOVER_CACHE = { ttlMs: 3_600_000, cacheScope: "public" } as const;
const TOOLS_CACHE = { ttlMs: 300_000, cacheScope: "public" } as const;

// Returns the header that disagrees with the body, or undefined when they match.
function headerMismatch(message: JsonRpcMessage, version: string, headers: Headers) {
  if (headers.get("mcp-protocol-version") !== version) return "MCP-Protocol-Version";
  if (headers.get("mcp-method") !== message.method) return "Mcp-Method";
  if (message.method === "tools/call" && headers.get("mcp-name") !== message.params?.name) return "Mcp-Name";
}

async function callTool(server: McpServer, id: JsonRpcMessage["id"], params: Record<string, unknown>, modern: boolean) {
  const name = typeof params.name === "string" ? params.name : "";
  if (!server.tools.some((tool) => tool.name === name)) return rpcError(id, -32602, `Unknown tool: ${name}`);
  const { status, body } = await server.callTool(name, params.arguments);
  // Compact JSON keeps long drill lists inside client tool-result limits; structuredContent carries the same data.
  return reply(id, { ...(modern && { resultType: "complete" }), content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body, isError: status >= 400 });
}

async function handleModern(message: JsonRpcMessage, version: string, headers: Headers, server: McpServer): Promise<McpReply> {
  const { id, method, params = {} } = message;
  if (!MODERN_VERSIONS.includes(version)) return rpcError(id, -32022, "Unsupported protocol version", { supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], requested: version }, 400);
  const mismatch = headerMismatch(message, version, headers);
  if (mismatch) return rpcError(id, -32020, `Header mismatch: ${mismatch} is missing or does not match the request body`, undefined, 400);
  if (method === "server/discover") return reply(id, { resultType: "complete", supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], capabilities: { tools: {} }, _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO }, instructions: server.instructions, ...DISCOVER_CACHE });
  if (method === "ping") return reply(id, { resultType: "complete" });
  if (method === "tools/list") return reply(id, { resultType: "complete", tools: toolList(server.tools), ...TOOLS_CACHE });
  if (method === "tools/call") return callTool(server, id, params, true);
  return rpcError(id, -32601, `Method not found: ${method}`, undefined, 404);
}

async function handleLegacy(message: JsonRpcMessage, server: McpServer): Promise<McpReply> {
  const { id, method, params = {} } = message;
  if (method === "initialize") {
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    return reply(id, { protocolVersion: LEGACY_VERSIONS.includes(requested) ? requested : LEGACY_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: server.instructions });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: toolList(server.tools) });
  if (method === "tools/call") return callTool(server, id, params, false);
  return rpcError(id, -32601, `Method not found: ${method}`);
}

export function handleMessage(message: JsonRpcMessage, headers: Headers, server: McpServer): Promise<McpReply> {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") return Promise.resolve(rpcError(message?.id, -32600, "Invalid Request"));
  const meta = message.params?._meta as Record<string, unknown> | undefined;
  const version = meta?.[VERSION_META] ?? headers.get("mcp-protocol-version");
  // A request is modern when it names a version outside the legacy list; legacy clients send the
  // header too, with a legacy version, after initialize.
  return typeof version === "string" && !LEGACY_VERSIONS.includes(version) ? handleModern(message, version, headers, server) : handleLegacy(message, server);
}
