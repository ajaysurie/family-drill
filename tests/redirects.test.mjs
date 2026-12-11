import assert from "node:assert/strict";
import test from "node:test";
import { loadLib } from "./helpers/load-ts.mjs";

const lib = await loadLib(["redirects.ts"]);
const { redirectMatches, describeRedirect, isAllowedRedirect } = await lib.import("redirects");
test.after(lib.cleanup);

test("native apps on a random loopback port match their registered loopback redirect", () => {
  const claudeCode = ["http://localhost/callback", "http://127.0.0.1/callback"];
  assert.equal(redirectMatches(claudeCode, "http://localhost:54321/callback"), true);
  assert.equal(redirectMatches(claudeCode, "http://127.0.0.1:61000/callback"), true);
  assert.equal(redirectMatches(claudeCode, "http://localhost:54321/other"), false, "the path must match");
  assert.equal(redirectMatches(claudeCode, "http://evil.example:54321/callback"), false, "only loopback hosts ignore the port");
  assert.equal(redirectMatches(["https://assistant.example/cb"], "https://assistant.example:8443/cb"), false, "web redirects match exactly");
  assert.equal(redirectMatches(["https://assistant.example/cb"], "https://assistant.example/cb"), true);
});

test("the consent page never shows a custom scheme's made-up host as a website", () => {
  assert.equal(describeRedirect("https://claude.ai/api/callback"), "claude.ai");
  assert.equal(describeRedirect("http://localhost:54321/callback"), "an app on this device");
  assert.equal(describeRedirect("claude.ai://claude.ai/callback"), "an app on this device (claude.ai:)");
});

test("redirects must be HTTPS, loopback, or an app's own scheme", () => {
  for (const ok of ["https://a.example/cb", "http://localhost/cb", "http://127.0.0.1:9/cb", "com.example.app:/cb"]) assert.equal(isAllowedRedirect(ok), true, ok);
  for (const bad of ["http://a.example/cb", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "not a url"]) assert.equal(isAllowedRedirect(bad), false, bad);
});
