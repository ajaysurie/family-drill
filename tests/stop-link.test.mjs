import assert from "node:assert/strict";
import test from "node:test";
import { loadLib } from "./helpers/load-ts.mjs";

const lib = await loadLib(["email-assets.ts", "stop-link.ts"]);
const { stopToken, memberIdFromStopToken } = await lib.import("stop-link");
test.after(lib.cleanup);

test("a heads-up stop link names one member and can't be forged", () => {
  const token = stopToken("member-123", "secret-a");
  assert.equal(memberIdFromStopToken(token, "secret-a"), "member-123");
  assert.equal(memberIdFromStopToken(token, "secret-b"), undefined, "another server's secret doesn't verify it");
  const [, signature] = token.split(".");
  const forged = `${Buffer.from("member-456").toString("base64url")}.${signature}`;
  assert.equal(memberIdFromStopToken(forged, "secret-a"), undefined, "swapping the member id breaks the signature");
  assert.equal(memberIdFromStopToken("garbage", "secret-a"), undefined);
  assert.equal(stopToken("member-123", undefined), undefined, "no secret, no link");
});
