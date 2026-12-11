import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, lt, notExists } from "drizzle-orm";
import { fetchClientMetadata, isMetadataClientId } from "./client-metadata";
import { db, ensureSchema } from "./db";
import { appBaseUrl } from "./email-assets";
import { oauthClients, oauthCodes } from "./schema";
import { verifyInstall } from "./store";
import { describeRedirect, isAllowedRedirect, redirectMatches } from "./redirects";

export { describeRedirect, isAllowedRedirect, redirectMatches };

// OAuth 2.1 for MCP connectors (Meta Muse, Claude, ChatGPT and others that sign in instead of
// taking a pasted secret). The access token it issues is the household's install code, so
// "Replace code" on the install page revokes every connected assistant at once.
export const OAUTH_SCOPE = "family-drill";
const CODE_TTL_MS = 10 * 60_000;
const REGISTER_HOURLY_CAP = 60;
const STALE_CLIENT_TTL_MS = 30 * 24 * 60 * 60_000;

export const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name", "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id" };

export const authorizationServerMetadata = (base: string) => ({
  issuer: base,
  authorization_endpoint: `${base}/oauth/authorize`,
  token_endpoint: `${base}/oauth/token`,
  registration_endpoint: `${base}/oauth/register`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
  scopes_supported: [OAUTH_SCOPE],
});

export const protectedResourceMetadata = (base: string) => ({ resource: `${base}/api/mcp`, resource_name: "Family Drill", authorization_servers: [base], scopes_supported: [OAUTH_SCOPE], bearer_methods_supported: ["header"] });

// Every redirect back to the assistant names this server as issuer (RFC 9207), so a client talking
// to several authorization servers can tell which one answered.
export function authorizationResponse(redirectUri: string, values: Record<string, string>, state?: string) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  if (state) url.searchParams.set("state", state);
  url.searchParams.set("iss", appBaseUrl());
  return url.toString();
}

export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export async function registerClient(body: unknown) {
  const { client_name, redirect_uris } = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 10 || redirect_uris.some((uri) => typeof uri !== "string" || uri.length > 500 || !isAllowedRedirect(uri))) return { error: "invalid_redirect_uri" } as const;
  const name = typeof client_name === "string" && client_name.trim() ? client_name.trim().slice(0, 100) : "An AI assistant";
  await ensureSchema();
  const hourAgo = new Date(Date.now() - 60 * 60_000);
  const [{ recent }] = await db.select({ recent: count() }).from(oauthClients).where(gt(oauthClients.createdAt, hourAgo));
  if (recent >= REGISTER_HOURLY_CAP) return { error: "rate_limited" } as const;
  // Prune stale unused clients opportunistically so anonymous registrations cannot grow the table unboundedly.
  const staleBefore = new Date(Date.now() - STALE_CLIENT_TTL_MS);
  await db.delete(oauthClients).where(and(
    lt(oauthClients.createdAt, staleBefore),
    notExists(db.select({ code: oauthCodes.code }).from(oauthCodes).where(and(eq(oauthCodes.clientId, oauthClients.id), gt(oauthCodes.expiresAt, new Date())))),
  ));
  const [client] = await db.insert(oauthClients).values({ id: randomBytes(16).toString("hex"), name, redirectUris: JSON.stringify(redirect_uris) }).returning();
  return { client: { id: client.id, name: client.name, redirectUris: redirect_uris as string[] } } as const;
}

async function getClient(id: string) {
  await ensureSchema();
  if (isMetadataClientId(id)) {
    // Re-read the document on every sign-in so a changed name or redirect list takes effect; the
    // stored row only exists so codes can reference the client.
    const metadata = await fetchClientMetadata(id, isAllowedRedirect);
    if (!metadata) return;
    const values = { name: metadata.name, redirectUris: JSON.stringify(metadata.redirectUris) };
    await db.insert(oauthClients).values({ id, ...values }).onConflictDoUpdate({ target: oauthClients.id, set: values });
    return { id, ...metadata };
  }
  const [row] = await db.select().from(oauthClients).where(eq(oauthClients.id, id));
  return row && { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirectUris) as string[] };
}

export type AuthorizeRequest = { clientId: string; clientName: string; redirectUri: string; state?: string; codeChallenge: string };

// Every problem found before the organizer has chosen Allow or Cancel is shown on Family Drill's own
// page. Anyone can register a client, so redirecting those errors would turn this domain into an
// open redirect to any address (RFC 9700 section 4.11.2).
export async function parseAuthorizeRequest(params: Record<string, string | undefined>): Promise<{ request: AuthorizeRequest } | { error: string }> {
  const client = params.client_id ? await getClient(params.client_id) : undefined;
  if (!client) return { error: params.client_id && isMetadataClientId(params.client_id) ? "Family Drill couldn't read this assistant's connection details. Try adding the connector again in a minute." : "This assistant isn't registered with Family Drill. Try adding the connector again." };
  const redirectUri = params.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !isAllowedRedirect(redirectUri) || !redirectMatches(client.redirectUris, redirectUri)) return { error: "The assistant sent a return address Family Drill doesn't recognize." };
  if (params.response_type !== "code") return { error: "This assistant asked to connect in a way Family Drill doesn't support. Try adding the connector again, or use the install code instead." };
  if (!params.code_challenge || params.code_challenge_method !== "S256") return { error: "This assistant's request is missing a security step Family Drill requires. Try adding the connector again, or use the install code instead." };
  return { request: { clientId: client.id, clientName: client.name, redirectUri, state: params.state, codeChallenge: params.code_challenge } };
}

export async function issueCode(organizerId: string, request: AuthorizeRequest) {
  const install = await verifyInstall(organizerId);
  if (!install) return;
  const code = randomBytes(32).toString("base64url");
  await db.insert(oauthCodes).values({ code, clientId: request.clientId, organizerId, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge, expiresAt: new Date(Date.now() + CODE_TTL_MS) });
  return authorizationResponse(request.redirectUri, { code }, request.state);
}

export async function exchangeCode(form: URLSearchParams) {
  if (form.get("grant_type") !== "authorization_code") return { error: "unsupported_grant_type" } as const;
  const code = form.get("code"), verifier = form.get("code_verifier");
  if (!code || !verifier) return { error: "invalid_request" } as const;
  await ensureSchema();
  // Marking the code used in the same statement that reads it makes a replayed code fail.
  const [row] = await db.update(oauthCodes).set({ usedAt: new Date() }).where(and(eq(oauthCodes.code, code), isNull(oauthCodes.usedAt), gt(oauthCodes.expiresAt, new Date()))).returning();
  if (!row) return { error: "invalid_grant" } as const;
  const clientId = form.get("client_id"), redirectUri = form.get("redirect_uri");
  if ((clientId && clientId !== row.clientId) || (redirectUri && redirectUri !== row.redirectUri) || pkceChallenge(verifier) !== row.codeChallenge) return { error: "invalid_grant" } as const;
  const install = await verifyInstall(row.organizerId);
  return install ? { token: { access_token: install.botToken, token_type: "Bearer", scope: OAUTH_SCOPE } } as const : { error: "invalid_grant" } as const;
}
