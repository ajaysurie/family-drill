import test from "node:test";
import assert from "node:assert/strict";
import { loadLib } from "./helpers/load-ts.mjs";

const lib = await loadLib(["mcp-protocol.ts"]);
const { handleMessage } = await lib.import("mcp-protocol");
test.after(lib.cleanup);

const calls = [];
const server = {
  instructions: "Call get_status first.",
  tools: [{ name: "get_status", title: "Check setup", description: "Start here.", inputSchema: { type: "object" }, readOnly: true }],
  callTool: async (name, args) => { calls.push([name, args]); return { status: 200, body: { ready: true } }; },
};
const modern = (method, params = {}, headers = {}) => handleMessage(
  { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } },
  new Headers({ "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, ...(params.name && { "Mcp-Name": params.name }), ...headers }),
  server,
);
const legacy = (method, params = {}) => handleMessage({ jsonrpc: "2.0", id: 1, method, params }, new Headers(), server);

test("a modern client can discover the server without a handshake", async () => {
  const { status, body } = await modern("server/discover");
  assert.equal(status, 200);
  assert.equal(body.result.resultType, "complete");
  assert.ok(body.result.supportedVersions.includes("2026-07-28"));
  assert.ok(body.result.supportedVersions.includes("2025-11-25"));
  assert.deepEqual(body.result.capabilities, { tools: {} });
  assert.equal(body.result.instructions, server.instructions);
  assert.equal(body.result.ttlMs, 3600000, "2026-07-28 requires caching hints on discover");
  assert.equal(body.result.cacheScope, "public");
});

test("modern tool calls run and mark their results complete", async () => {
  const list = await modern("tools/list");
  assert.equal(list.body.result.resultType, "complete");
  assert.equal(list.body.result.tools[0].name, "get_status");
  assert.equal(typeof list.body.result.ttlMs, "number", "tools/list carries ttlMs, or the official SDK client rejects it");
  assert.equal(list.body.result.cacheScope, "public");
  const call = await modern("tools/call", { name: "get_status", arguments: { a: 1 } });
  assert.equal(call.status, 200);
  assert.equal(call.body.result.resultType, "complete");
  assert.deepEqual(call.body.result.structuredContent, { ready: true });
  assert.deepEqual(calls.at(-1), ["get_status", { a: 1 }]);
});

test("modern requests whose headers disagree with the body are refused", async () => {
  const wrongMethod = await modern("tools/list", {}, { "Mcp-Method": "tools/call" });
  assert.equal(wrongMethod.status, 400);
  assert.equal(wrongMethod.body.error.code, -32020);
  const missingName = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_status", _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }, new Headers({ "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" }), server);
  assert.equal(missingName.status, 400);
  assert.equal(missingName.body.error.code, -32020);
});

test("an unknown version gets the supported list, and an unknown method a 404", async () => {
  const future = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } }, new Headers({ "MCP-Protocol-Version": "2099-01-01", "Mcp-Method": "tools/list" }), server);
  assert.equal(future.status, 400);
  assert.equal(future.body.error.code, -32022);
  assert.equal(future.body.error.data.requested, "2099-01-01");
  assert.ok(future.body.error.data.supported.includes("2026-07-28"));
  const unknown = await modern("resources/list");
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, -32601);
});

test("legacy clients still get the initialize handshake", async () => {
  const known = await legacy("initialize", { protocolVersion: "2025-06-18" });
  assert.equal(known.body.result.protocolVersion, "2025-06-18");
  assert.equal(known.body.result.serverInfo.name, "family-drill");
  const unknown = await legacy("initialize", { protocolVersion: "2024-01-01" });
  assert.equal(unknown.body.result.protocolVersion, "2025-11-25");
  const list = await legacy("tools/list");
  assert.equal(list.status, 200);
  assert.equal(list.body.result.resultType, undefined);
  assert.equal((await legacy("resources/list")).body.error.code, -32601);
});

test("tool hints come from each tool, and only read-only tools skip the destructive hint", async () => {
  const hinted = { ...server, tools: [
    { name: "list_members", title: "List", description: "", inputSchema: { type: "object" }, readOnly: true },
    { name: "send_drill", title: "Send", description: "", inputSchema: { type: "object" }, readOnly: false, destructive: true, openWorld: true },
    { name: "resume_drills", title: "Resume", description: "", inputSchema: { type: "object" }, readOnly: false, idempotent: true },
  ] };
  const { body } = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, new Headers(), hinted);
  const hints = Object.fromEntries(body.result.tools.map((tool) => [tool.name, tool.annotations]));
  assert.deepEqual(hints.list_members, { title: "List", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(hints.send_drill, { title: "Send", readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
  assert.equal(hints.resume_drills.destructiveHint, false);
  assert.equal(hints.resume_drills.idempotentHint, true);
});

test("tool results send compact JSON text alongside the structured content", async () => {
  const call = await legacy("tools/call", { name: "get_status", arguments: {} });
  assert.equal(call.body.result.content[0].text, JSON.stringify({ ready: true }));
});
