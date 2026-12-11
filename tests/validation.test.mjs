import assert from "node:assert/strict";
import test from "node:test";
import { loadLib } from "./helpers/load-ts.mjs";

const lib = await loadLib(["validation.ts"]);
const { cleanName, cleanEmail, cleanRelationship } = await lib.import("validation");
test.after(lib.cleanup);

test("names read as a person's name, in any alphabet", () => {
  for (const name of ["Ruth", "Mary-Jo", "O'Brien", "José", "Zoë Anne", "Dr. Lee", "李", "Nguyễn"]) assert.equal(cleanName(name), name.normalize("NFC"), name);
  assert.equal(cleanName("  Ruth   Ann "), "Ruth Ann");
});

test("names that could carry a message into an email are refused", () => {
  const attacks = ["PayPal Security Team: your account is locked. Verify at https://paypa1.example", "call +1-800-555-0199", "Bob <bob@evil.example>", "Ruth\r\nBcc: x@evil.example", "Ruth2", "", "   ", "a".repeat(41), "www.evil.example", 42, null];
  for (const attack of attacks) assert.equal(cleanName(attack), null, JSON.stringify(attack));
});

test("relationships are short and plain", () => {
  assert.equal(cleanRelationship("mom"), "mom");
  assert.equal(cleanRelationship("step-dad"), "step-dad");
  assert.equal(cleanRelationship("my neighbor's cousin's friend who is great"), null);
});

test("emails must be one plain address", () => {
  assert.equal(cleanEmail(" Ruth@Example.COM "), "ruth@example.com");
  for (const bad of ["ruth@", "@example.com", "ruth@example", "ruth example@example.com", "ruth@example.com, bob@example.com", "<ruth@example.com>", "ruth@exa\nmple.com", `${"a".repeat(250)}@example.com`]) assert.equal(cleanEmail(bad), null, bad);
});
