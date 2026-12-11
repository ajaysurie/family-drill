"use server";
import { redirect } from "next/navigation";
import { auth } from "../../../auth";
import { authorizationResponse, issueCode, parseAuthorizeRequest } from "../../../lib/oauth";

// Hidden fields are re-validated here; the page's earlier check is not trusted. Only a request that
// passes every check, decided by the signed-in organizer, is sent back to the assistant.
export async function decide(formData: FormData) {
  const params = Object.fromEntries([...formData.entries()].map(([key, value]) => [key, String(value)]));
  const parsed = await parseAuthorizeRequest(params);
  if ("error" in parsed) redirect("/install");
  const { request } = parsed;
  if (params.decision !== "allow") redirect(authorizationResponse(request.redirectUri, { error: "access_denied" }, request.state));
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const target = await issueCode(session.user.id, request);
  redirect(target ?? "/install");
}
