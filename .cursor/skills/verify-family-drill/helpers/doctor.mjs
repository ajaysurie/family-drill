import { request, baseUrl } from "./lib.mjs";
import { classifyHtml } from "./selectors.mjs";

// Real-server HTTP proof: public pages render with product language, organizer pages send a signed-out
// visitor to sign-in, the lesson page has no credential fields, and the agent discovery files exist.
let failed = false;
const report = (ok, line) => { console.log(`${ok ? "PASS" : "FAIL"} ${line}`); failed ||= !ok; };

for (const path of ["/", "/docs/bot", "/docs/start", "/docs/safety", "/docs/privacy", "/examples", "/learn", "/d/drill-leo"]) {
  try {
    const response = await request(path);
    const html = await response.text();
    const page = classifyHtml(html);
    const credentialSafe = path.startsWith("/d/") ? !page.hasCredentialField : true;
    report(response.status === 200 && page.hasFamilyLanguage && credentialSafe, `${path}: HTTP ${response.status}, family language ${page.hasFamilyLanguage ? "yes" : "no"}${path.startsWith("/d/") ? `, credential fields ${page.hasCredentialField ? "found" : "none"}` : ""}`);
  } catch (error) { report(false, `${path}: ${error.message}`); }
}
for (const path of ["/install", "/household", "/admin"]) {
  try {
    const response = await request(path);
    const location = response.headers.get("location") ?? "";
    report([302, 303, 307, 308].includes(response.status) && location.includes("/login"), `${path} signed out: HTTP ${response.status} -> ${location || "(no redirect)"}`);
  } catch (error) { report(false, `${path}: ${error.message}`); }
}
for (const path of ["/llms.txt", "/agent.md", "/openapi.json", "/api/bot/tools", "/.well-known/oauth-protected-resource"]) {
  try {
    const response = await request(path);
    report(response.status === 200, `${path}: HTTP ${response.status}`);
  } catch (error) { report(false, `${path}: ${error.message}`); }
}
try {
  const response = await request("/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  report(response.status === 401 && /resource_metadata=/.test(response.headers.get("www-authenticate") ?? ""), `/api/mcp without a code: HTTP ${response.status} with sign-in metadata`);
} catch (error) { report(false, `/api/mcp: ${error.message}`); }

if (failed) { console.error(`Doctor failed against ${baseUrl}`); process.exit(1); }
console.log(`Doctor passed against ${baseUrl}`);
