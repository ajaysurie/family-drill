import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("verified organizers receive a copyable install code", async () => {
  const [page, client, login, constants, installConfig, store, setup] = await Promise.all([
    read("../app/install/page.tsx"), read("../app/copy-button.tsx"),
    read("../app/login/actions.ts"), read("../lib/constants.ts"),
    read("../lib/bot-install.ts"), read("../lib/store.ts"), read("../app/assistant-setup.tsx"),
  ]);
  assert.match(page, /await auth\(\)/);
  assert.match(page, /verifyInstall\(session\.user\.id\)/);
  assert.match(client, /navigator\.clipboard\.writeText\(value\)/);
  assert.match(page, /<CopyButton value=\{install\.botToken\} \/>/);
  assert.match(page, /<AssistantSetup appUrl=\{appBaseUrl\(\)\} code=\{install\.botToken\} \/>/);
  for (const assistant of ["Claude", "ChatGPT", "Grok", "Meta Muse", "Other"]) assert.match(setup, new RegExp(assistant));
  assert.match(setup, /\/api\/mcp\/\$\{code\}/);
  assert.match(setup, /\/agent\.md/);
  assert.match(page, /Keep this code private/);
  assert.match(login, /redirectTo: safeNext\(formData\.get\("next"\)\)/);
  assert.match(constants, /https:\/\/app\.familydrill\.com/);
  assert.match(installConfig, /BOT_INSTALL_URL: string \| null = (?:null|"https:\/\/x\.ai\/bot\/[\w-]+")/);
  const verifyInstall = store.match(/export async function verifyInstall[\s\S]*?export async function setPaused/)?.[0] ?? "";
  assert.ok(verifyInstall.indexOf("await activateHousehold(organizerId)") < verifyInstall.indexOf("db.insert(botInstalls)"), "agreement is activated before install credentials are issued");
  assert.match(store, /state\.status === "active"/);
  assert.match(verifyInstall, /if \(existing\?\.active && !rotate\) return/, "revisiting the install page keeps the connected code");
  assert.doesNotMatch(verifyInstall.match(/onConflictDoUpdate\(\{[^)]*\}\)/)?.[0] ?? "", /householdPaused/, "replacing the code never un-pauses the household");
  for (const forbidden of ["bot_token", "Bearer", "ESP"]) assert.doesNotMatch(page + client, new RegExp(forbidden, "i"));
});

test("an active legacy install heals its draft agreement before a member write", async () => {
  const [store, membersRoute, tools] = await Promise.all([
    read("../lib/store.ts"),
    read("../app/api/bot/members/route.ts"),
    read("../lib/bot-tools.ts"),
  ]);
  const addMemberTool = tools.match(/name: "add_member"[\s\S]*?name: "update_member"/)?.[0] ?? "";
  const canOperate = store.match(/export async function canOperate[\s\S]*?\n\}/)?.[0] ?? "";

  assert.match(canOperate, /state\?\.active && !state\.paused && state\.status === "draft"/);
  assert.ok(canOperate.indexOf("await activateHousehold(organizerId, q)") < canOperate.lastIndexOf("await getOperationState(organizerId, q)"), "draft agreement is activated before operation state is re-evaluated");
  assert.match(canOperate, /state\?\.active && !state\.paused && state\.status === "active"/);
  assert.match(membersRoute, /runBotTool\("add_member", auth\.bot\.organizerId, \{ agreed: true, \.\.\.body \}\)/, "the original contract keeps working without the agreed flag");
  assert.ok(addMemberTool.indexOf("await canOperate(organizerId)") > 0 && addMemberTool.indexOf("await canOperate(organizerId)") < addMemberTool.indexOf("await addMember(organizerId"), "member creation uses the self-healing operation check");
});

test("sign-in returns only to same-site paths", async () => {
  const { loadLib } = await import("./helpers/load-ts.mjs");
  const lib = await loadLib(["safe-next.ts"]);
  const { safeNext } = await lib.import("safe-next");
  try {
    assert.equal(safeNext("/oauth/authorize?client_id=abc"), "/oauth/authorize?client_id=abc");
    assert.equal(safeNext(undefined), "/install");
    assert.equal(safeNext("https://evil.example/steal"), "/install");
    assert.equal(safeNext("//evil.example"), "/install");
    assert.equal(safeNext("/.//evil.example"), "/install");
    for (const sneaky of ["/\\evil.example", "/\\/evil.example", "/\t/evil.example", "/%5Cevil.example", " /install", "/\nevil"]) {
      const target = safeNext(decodeURIComponent(sneaky));
      assert.equal(new URL(target, "https://app.example").origin, "https://app.example", `${JSON.stringify(sneaky)} stays on our site`);
      assert.doesNotMatch(target, /[\\\s]/);
    }
    assert.equal(safeNext("/oauth/authorize?a=1#x"), "/oauth/authorize?a=1#x");
  } finally {
    await lib.cleanup();
  }
});
