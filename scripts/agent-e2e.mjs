// End-to-end checks of the agent API's consent and abuse rules against a running Family Drill server.
// It seeds its own households straight into the database, so point it only at a local or test database.
//
//   BASE_URL=http://127.0.0.1:3000 DATABASE_URL=postgres://... node --test scripts/agent-e2e.mjs
//
// Run the server with MAIL_ADAPTER=console. Checks that need a real browser (a relative pressing Stop on a
// lesson page) use Playwright when it is installed and are skipped otherwise.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import postgres from "postgres";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the test server's database.");
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 2, onnotice: () => {} });
const run = randomBytes(3).toString("hex");
after(() => sql.end());

// ---------------------------------------------------------------- helpers
async function household(tag, { members = ["Maya", "Leo"], timeZone = "America/Chicago" } = {}) {
  const slug = `e2e-${run}-${tag}`, organizerId = `organizer-${slug}`, householdId = `household-${slug}`, session = `session-${slug}-${randomUUID()}`;
  // App-computed UTC times, like the app itself writes, so the database session's time zone doesn't matter.
  const at = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
  await sql`insert into "Organizer" (id, name, email, "emailVerified") values (${organizerId}, 'Priya', ${`${slug}@example.test`}, ${at()}::timestamp)`;
  await sql`insert into "HouseholdAgreement" (id, "organizerId", "termsVersion", status, "activatedAt", "timeZone") values (${householdId}, ${organizerId}, '2026-09-01', 'active', ${at()}::timestamp, ${timeZone})`;
  await sql`insert into "Session" ("sessionToken", "userId", expires) values (${session}, ${organizerId}, ${at(86_400_000)}::timestamp)`;
  const cookie = `authjs.session-token=${session}`;
  const install = await fetch(`${BASE}/api/bot/install/start`, { method: "POST", headers: { cookie } }).then((response) => response.json());
  assert.ok(install.botToken, "the install route issued a code");
  const ids = {};
  for (const name of members) {
    const added = await tool(install.botToken, "add_member", { name, email: `${name.toLowerCase()}.${slug}@example.test`, agreed: true });
    assert.equal(added.status, 201, `${name} was added`);
    ids[name] = added.body.member.id;
  }
  return { slug, organizerId, householdId, cookie, code: install.botToken, ids };
}
async function tool(code, name, args = {}) {
  const response = await fetch(`${BASE}/api/bot/tools/${name}`, { method: "POST", headers: { authorization: `Bearer ${code}`, "content-type": "application/json" }, body: JSON.stringify(args) });
  return { status: response.status, body: await response.json() };
}
async function rpc(code, body, headers = {}) {
  const response = await fetch(`${BASE}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${code}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify(body) });
  return { status: response.status, body: response.status === 202 ? null : await response.json() };
}
const inHours = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();
const tokenFor = async (drillId) => (await sql`select "drillToken" from "Attempt" where id = ${drillId}`)[0].drillToken;
async function browser() {
  try { const { chromium } = await import("playwright"); return await chromium.launch(); } catch { return undefined; }
}

// ---------------------------------------------------------------- MCP and discovery
describe("MCP", () => {
  let home;
  before(async () => { home = await household("mcp"); });

  it("serves both protocol eras with valid, hinted tool schemas", async () => {
    const init = await rpc(home.code, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } });
    assert.equal(init.body.result.serverInfo.name, "family-drill");
    const modern = { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" };
    const list = await rpc(home.code, { jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }, modern);
    assert.equal(typeof list.body.result.ttlMs, "number");
    assert.equal(list.body.result.cacheScope, "public");
    for (const definition of list.body.result.tools) {
      assert.equal(definition.inputSchema.type, "object", definition.name);
      assert.equal(definition.inputSchema.additionalProperties, false, definition.name);
      for (const key of definition.inputSchema.required ?? []) assert.ok(key in definition.inputSchema.properties, `${definition.name}.${key}`);
    }
    const hints = Object.fromEntries(list.body.result.tools.map((definition) => [definition.name, definition.annotations]));
    assert.equal(hints.send_drill.destructiveHint, true);
    assert.equal(hints.list_members.readOnlyHint, true);
    for (const protective of ["stop_member", "pause_drills", "cancel_drill"]) assert.equal(hints[protective].destructiveHint, false, `${protective} must never wait for an approval prompt`);
  });

  it("caps batches and runs their entries one at a time", async () => {
    const tooMany = Array.from({ length: 11 }, (_, index) => ({ jsonrpc: "2.0", id: index, method: "ping" }));
    assert.equal((await rpc(home.code, tooMany)).status, 400);
    const scenarios = (await tool(home.code, "list_scenarios")).body.scenarios.map((scenario) => scenario.id);
    const sends = Array.from({ length: 8 }, (_, index) => ({ jsonrpc: "2.0", id: index, method: "tools/call", params: { name: "send_drill", arguments: { memberId: home.ids.Maya, scenarioId: scenarios[index] } } }));
    const replies = (await rpc(home.code, sends)).body;
    assert.equal(replies.filter((reply) => !reply.result.isError).length, 5, "a batch can't pass the five-an-hour limit");
  });
});

// ---------------------------------------------------------------- consent
describe("consent", () => {
  it("only adds people the organizer says agreed", async () => {
    const home = await household("agree", { members: [] });
    const refused = await tool(home.code, "add_member", { name: "Bob", email: `bob.${home.slug}@example.test` });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error, "consent_required");
    const legacy = await fetch(`${BASE}/api/bot/members`, { method: "POST", headers: { authorization: `Bearer ${home.code}`, "content-type": "application/json" }, body: JSON.stringify({ name: "Ruth", email: `ruth.${home.slug}@example.test` }) });
    assert.equal(legacy.status, 201, "the original REST contract keeps working");
  });

  it("replacing the code keeps a paused household paused", async () => {
    const home = await household("replace");
    await tool(home.code, "pause_drills");
    const fresh = await fetch(`${BASE}/api/bot/install/start`, { method: "POST", headers: { cookie: home.cookie } }).then((response) => response.json());
    assert.equal(fresh.householdPaused, true);
    assert.equal((await tool(home.code, "get_status")).status, 401, "the old code is retired");
    assert.equal((await tool(fresh.botToken, "get_status")).body.householdPaused, true);
  });

  it("every stop cancels queued drills: legacy pause, a member's stop, and removal", async () => {
    const home = await household("stops", { members: ["Maya", "Leo", "Ruth"] });
    const queue = async (name) => (await tool(home.code, "send_drill", { memberId: home.ids[name], sendAt: inHours(30) })).body.drillId;
    const outcome = async (drillId) => (await tool(home.code, "list_drills", { limit: 100 })).body.drills.find((drill) => drill.drillId === drillId)?.outcome;
    const maya = await queue("Maya");
    const paused = await fetch(`${BASE}/api/bot/pause`, { method: "POST", headers: { authorization: `Bearer ${home.code}` } }).then((response) => response.json());
    assert.deepEqual(paused.cancelledDrills, [maya]);
    assert.equal(await outcome(maya), "cancelled");
    await tool(home.code, "resume_drills");
    const leo = await queue("Leo");
    assert.deepEqual((await tool(home.code, "stop_member", { memberId: home.ids.Leo })).body.cancelledDrills, [leo]);
    const ruth = await queue("Ruth");
    assert.deepEqual((await tool(home.code, "remove_member", { memberId: home.ids.Ruth })).body.cancelledDrills, [ruth]);
  });

  it("a relative's own stop is sticky: the assistant can't undo it or re-add them", async (t) => {
    const chromium = await browser();
    if (!chromium) return t.skip("Playwright is not installed");
    const home = await household("self-stop");
    const sent = await tool(home.code, "send_drill", { memberId: home.ids.Leo });
    const page = await chromium.newPage();
    try {
      await page.goto(`${BASE}/d/${await tokenFor(sent.body.drillId)}`);
      await page.getByRole("button", { name: "Stop practice emails" }).click();
      await page.waitForURL(/stopped=1/);
      const restart = await tool(home.code, "update_member", { memberId: home.ids.Leo, receivingDrills: true });
      assert.equal(restart.body.error, "stopped_themselves");
      const members = (await tool(home.code, "list_members")).body.members;
      assert.equal(members.find((member) => member.id === home.ids.Leo).stoppedBy, "member");
      assert.ok((await tool(home.code, "list_events")).body.events.some((event) => event.type === "member.stopped"));
      await tool(home.code, "remove_member", { memberId: home.ids.Leo });
      const readd = await tool(home.code, "add_member", { name: "Leo", email: `leo.${home.slug}@example.test`, agreed: true });
      assert.equal(readd.body.error, "stopped_themselves");
      const moved = await tool(home.code, "update_member", { memberId: home.ids.Maya, email: `leo.${home.slug}@example.test` });
      assert.equal(moved.body.error, "stopped_themselves", "an email change can't point another member at someone who stopped");
      // The REST drill route never hands the agent the relative's own link, which could undo their stop.
      const rest = await fetch(`${BASE}/api/bot/drills`, { method: "POST", headers: { authorization: `Bearer ${home.code}`, "content-type": "application/json" }, body: JSON.stringify({ memberId: home.ids.Maya }) }).then((response) => response.json());
      assert.match(rest.revealPath, /^\/examples\//);
      assert.ok(!JSON.stringify(rest).includes(await tokenFor(rest.drillId)), "no drill token in the response");
    } finally { await chromium.close(); }
  });
});

// ---------------------------------------------------------------- abuse and retries
describe("limits and retries", () => {
  it("the hourly cap survives removing and re-adding a member", async () => {
    const home = await household("churn", { members: ["Maya"] });
    const scenarios = (await tool(home.code, "list_scenarios")).body.scenarios.map((scenario) => scenario.id);
    for (let index = 0; index < 5; index += 1) assert.equal((await tool(home.code, "send_drill", { memberId: home.ids.Maya, scenarioId: scenarios[index] })).status, 201);
    await tool(home.code, "remove_member", { memberId: home.ids.Maya });
    const again = await tool(home.code, "add_member", { name: "Maya", email: `maya.${home.slug}@example.test`, agreed: true });
    assert.equal((await tool(home.code, "send_drill", { memberId: again.body.member.id })).body.error, "rate_limited");
  });

  it("parallel surprise sends spread out and stay under the cap", async () => {
    const home = await household("parallel", { members: ["Maya", "Leo", "Ruth"] });
    const replies = await Promise.all(Array.from({ length: 8 }, () => tool(home.code, "send_drill", {})));
    const sent = replies.filter((reply) => reply.status === 201).map((reply) => reply.body.memberName);
    assert.deepEqual([...new Set(sent)].sort(), ["Leo", "Maya", "Ruth"], "each person gets one surprise drill");
    assert.equal(sent.length, 3);
  });

  it("the same request for the same person moments later is treated as a retry", async () => {
    const home = await household("implicit", { members: ["Maya"] });
    const first = await tool(home.code, "send_drill", { memberId: home.ids.Maya });
    const retry = await tool(home.code, "send_drill", { memberId: home.ids.Maya });
    assert.equal(retry.body.drillId, first.body.drillId);
    assert.equal(retry.body.replayed, true);
  });

  it("an idempotency key turns a retry into the first drill", async () => {
    const home = await household("retry", { members: ["Maya"] });
    const first = await tool(home.code, "send_drill", { idempotencyKey: "retry-1" });
    const retry = await tool(home.code, "send_drill", { idempotencyKey: "retry-1" });
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.drillId, first.body.drillId);
    assert.equal(retry.body.replayed, true);
    assert.equal((await tool(home.code, "list_drills")).body.drills.length, 1);
  });

  it("heads-up emails go once per address and names can't carry a message", async () => {
    const home = await household("headsup", { members: [] });
    const spam = await tool(home.code, "update_preferences", { organizerName: "PayPal Security: verify at https://evil.example" });
    assert.equal(spam.body.error, "invalid_preferences");
    const email = `nana.${home.slug}@example.test`;
    const first = await tool(home.code, "add_member", { name: "Nana", email, agreed: true, sendHeadsUp: true });
    assert.equal(first.body.headsUpSent, true);
    await tool(home.code, "remove_member", { memberId: first.body.member.id });
    const again = await tool(home.code, "add_member", { name: "Nana", email, agreed: true, sendHeadsUp: true });
    assert.equal(again.body.headsUpSent, false);
    assert.match(again.body.headsUpNote, /last 30 days/);
  });
});

// ---------------------------------------------------------------- sign-in redirects
describe("redirects", () => {
  it("authorize errors never leave Family Drill, and loopback ports match", async () => {
    const register = (uris) => fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Test", redirect_uris: uris }) }).then((response) => response.json());
    const evil = await register(["https://evil.example/phish"]);
    const bounced = await fetch(`${BASE}/oauth/authorize?client_id=${evil.client_id}&response_type=token`, { redirect: "manual" });
    assert.equal(bounced.status, 200, "shown on our page, not redirected");
    const home = await household("oauth", { members: [] });
    const native = await register(["http://localhost/callback"]);
    const params = new URLSearchParams({ client_id: native.client_id, response_type: "code", redirect_uri: "http://localhost:54321/callback", code_challenge: "x".repeat(43), code_challenge_method: "S256" });
    const consent = await fetch(`${BASE}/oauth/authorize?${params}`, { headers: { cookie: home.cookie }, redirect: "manual" });
    assert.match(await consent.text(), /Allow/, "a random loopback port reaches the consent page");
  });

  it("sign-in never forwards to another site", async () => {
    const home = await household("next", { members: [] });
    for (const next of ["/%5Cevil.example", "/%09/evil.example", "//evil.example"]) {
      const response = await fetch(`${BASE}/login?next=${next}`, { headers: { cookie: home.cookie }, redirect: "manual" });
      assert.equal(new URL(response.headers.get("location"), BASE).origin, new URL(BASE).origin, next);
    }
  });
});
