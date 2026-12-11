import { corsHeaders, registerClient } from "../../../lib/oauth";

const WINDOW_MS = 10 * 60_000;
const PER_IP_LIMIT = 10;
const ipHits = new Map<string, number[]>();

function clientIp(request: Request): string {
  return (
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function allowIp(ip: string, now = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  const recent = (ipHits.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= PER_IP_LIMIT) {
    ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 500) {
    for (const [key, times] of ipHits) {
      if (!times.some((ts) => ts > cutoff)) ipHits.delete(key);
    }
  }
  return true;
}

export async function POST(request: Request) {
  if (!allowIp(clientIp(request))) {
    return Response.json(
      { error: "too_many_requests", error_description: "Too many client registrations. Try again in a few minutes." },
      { status: 429, headers: { ...corsHeaders, "Retry-After": "600" } },
    );
  }
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "invalid_client_metadata" }, { status: 400, headers: corsHeaders }); }
  const result = await registerClient(body);
  if ("error" in result) {
    if (result.error === "rate_limited") {
      return Response.json(
        { error: "too_many_requests", error_description: "Too many client registrations. Try again later." },
        { status: 429, headers: { ...corsHeaders, "Retry-After": "3600" } },
      );
    }
    return Response.json({ error: result.error, error_description: "Redirect URIs must be HTTPS, localhost, or an app's own scheme." }, { status: 400, headers: corsHeaders });
  }
  const { client } = result;
  return Response.json({ client_id: client.id, client_name: client.name, redirect_uris: client.redirectUris, token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"] }, { status: 201, headers: corsHeaders });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: corsHeaders });
