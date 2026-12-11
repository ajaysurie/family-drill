import { createHmac, timingSafeEqual } from "node:crypto";
import { appBaseUrl } from "./email-assets";

// A signed link in the heads-up email lets a relative stop practice emails before any drill arrives,
// without an account. The signature uses AUTH_SECRET, so nobody can forge a link for someone else.
const signature = (memberId: string, secret: string) => createHmac("sha256", secret).update(`stop:${memberId}`).digest("base64url").slice(0, 32);

export function stopToken(memberId: string, secret = process.env.AUTH_SECRET) {
  return secret ? `${Buffer.from(memberId).toString("base64url")}.${signature(memberId, secret)}` : undefined;
}

export function memberIdFromStopToken(token: string, secret = process.env.AUTH_SECRET) {
  const [encoded, given] = token.split(".");
  if (!secret || !encoded || !given) return;
  const memberId = Buffer.from(encoded, "base64url").toString("utf8");
  const expected = signature(memberId, secret);
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected)) ? memberId : undefined;
}

export function stopUrlFor(memberId: string) {
  const token = stopToken(memberId);
  return token ? `${appBaseUrl()}/stop/${token}` : undefined;
}
