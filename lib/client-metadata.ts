import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP, type LookupFunction } from "node:net";

// OAuth Client ID Metadata Documents: an assistant may use an HTTPS URL as its client_id and host
// its name and redirect URIs there, instead of registering first. This is the registration method
// the MCP spec prefers, so connectors that skip dynamic registration still work.
export type ClientMetadata = { name: string; redirectUris: string[] };

const MAX_BYTES = 16_384;
const TIMEOUT_MS = 5_000;

export function isMetadataClientId(clientId: string) {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname !== "/" && !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

function isPublicV4(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)));
}

// Eight 16-bit groups, with "::" and a trailing dotted IPv4 part expanded.
function ipv6Groups(ip: string) {
  let text = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const dotted = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted[1].split(".").map(Number);
    text = text.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail = ""] = text.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const groups = text.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return groups.length === 8 ? groups.map((group) => parseInt(group || "0", 16)) : undefined;
}

const embeddedV4 = (groups: number[]) => `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;

// Loopback, private, link-local, CGNAT, unique-local, multicast and documentation ranges, including
// IPv4 addresses hidden inside IPv6 forms such as ::ffff:7f00:1. Fetching a metadata document must
// never let a stranger make this server call into its own network.
export function isPublicAddress(ip: string) {
  if (isIP(ip) === 4) return isPublicV4(ip);
  if (isIP(ip.replace(/^\[|\]$/g, "").split("%")[0]) !== 6) return false;
  const groups = ipv6Groups(ip);
  if (!groups) return false;
  const [g0, g1, g2, g3, g4, g5] = groups;
  if (groups.every((group) => group === 0)) return false; // ::
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) return isPublicV4(embeddedV4(groups)); // ::ffff:a.b.c.d, ::a.b.c.d and ::1
  if (g0 === 0x64 && g1 === 0xff9b) return isPublicV4(embeddedV4(groups)); // NAT64
  if (g0 === 0x2002) return isPublicV4(`${g1 >> 8}.${g1 & 255}.${g2 >> 8}.${g2 & 255}`); // 6to4
  if ((g0 & 0xfe00) === 0xfc00 || (g0 & 0xffc0) === 0xfe80 || (g0 & 0xff00) === 0xff00) return false; // unique local, link-local, multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return false; // documentation
  return true;
}

export function parseClientMetadata(clientId: string, document: unknown, isAllowedRedirect: (uri: string) => boolean): ClientMetadata | undefined {
  const { client_id, client_name, redirect_uris } = (document ?? {}) as Record<string, unknown>;
  if (client_id !== clientId) return;
  if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 10 || redirect_uris.some((uri) => typeof uri !== "string" || uri.length > 500 || !isAllowedRedirect(uri))) return;
  const name = typeof client_name === "string" && client_name.trim() ? client_name.trim().slice(0, 100) : new URL(clientId).hostname;
  return { name, redirectUris: redirect_uris as string[] };
}

// The connection goes to the exact address that was checked, so a DNS answer that changes between
// the check and the request (DNS rebinding) can't steer it inside the network. The body is read with
// a hard byte cap and a timeout, and redirects are never followed.
function fetchPinned(url: URL, address: string, family: number) {
  return new Promise<string | undefined>((resolve) => {
    const req = request({
      hostname: url.hostname.replace(/^\[|\]$/g, ""), servername: isIP(url.hostname.replace(/^\[|\]$/g, "")) ? undefined : url.hostname, port: url.port ? Number(url.port) : 443, path: `${url.pathname}${url.search}`, method: "GET",
      headers: { Accept: "application/json", "User-Agent": "FamilyDrill-OAuth/1.0" },
      lookup: ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => options?.all ? callback(null, [{ address, family }]) : callback(null, address, family)) as unknown as LookupFunction,
    }, (response) => {
      if (response.statusCode !== 200) { response.resume(); resolve(undefined); return; }
      const chunks: Buffer[] = []; let size = 0;
      response.on("data", (chunk: Buffer) => { size += chunk.length; if (size > MAX_BYTES) { req.destroy(); resolve(undefined); } else chunks.push(chunk); });
      response.on("end", () => resolve(size > MAX_BYTES ? undefined : Buffer.concat(chunks).toString("utf8")));
      response.on("error", () => resolve(undefined));
    });
    req.setTimeout(TIMEOUT_MS, () => { req.destroy(); resolve(undefined); });
    req.on("error", () => resolve(undefined));
    req.end();
  });
}

export async function fetchClientMetadata(clientId: string, isAllowedRedirect: (uri: string) => boolean) {
  if (!isMetadataClientId(clientId)) return;
  const url = new URL(clientId);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || !addresses.every(({ address }) => isPublicAddress(address))) return;
  const body = await fetchPinned(url, addresses[0].address, addresses[0].family);
  if (!body) return;
  try {
    return parseClientMetadata(clientId, JSON.parse(body), isAllowedRedirect);
  } catch {
    return;
  }
}
